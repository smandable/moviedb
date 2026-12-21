<?php

// CLI only: the whole repo sits under httpd's DocumentRoot, so without this
// guard a bare GET to this file would execute it via mod_php.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit(1);
}

/**
 * Keep site series together: move scenes out of the performer folders
 * (/Volumes/SP/<Performer>/) into the series folder they belong to
 * (/Volumes/Misc/<Series>/).
 *
 *   php scripts/consolidate_sp_into_misc.php             do it
 *   php scripts/consolidate_sp_into_misc.php --dry-run   only say what it would do
 *
 * Options:
 *   --sp=DIR            performer folders       (default /Volumes/SP)
 *   --misc=DIR          series folders          (default /Volumes/Misc)
 *   --min-free-gb=N     stop copying when the series drive would drop
 *                       below N GB free         (default 50)
 *   --log=FILE          one JSON line per action
 *                       (default ~/Library/Logs/moviedb-sp-into-misc.jsonl)
 *
 * What it does, for every video file under --sp:
 *   1. Duplicate: a file of exactly the same size (and more than 0 bytes) is
 *      already under --misc -> the performer-folder copy goes to the trash.
 *   2. Series scene: the filename starts with the word a series folder's own
 *      files start with ("Burningangel.18.06.26…" -> "Burning Angel") -> it
 *      is copied into that folder, the copy's size is checked, and only then
 *      does the original go to the trash.
 *   3. Empty: a 0-byte file goes to the trash.
 * Everything else stays where it is.
 *
 * How a series is recognised: the first dotted word of a filename, letters
 * and digits only, lowercased. It counts for a series folder when it is that
 * folder's name squashed the same way ("Pure Taboo" -> "puretaboo"), or when
 * at least 3 files under --misc start with it and at least 80% of those sit
 * in that one folder ("prdi" -> "Pretty Dirty"). LOOSE_PREFIXES lists first
 * words that pass that test but are not a site name; add to it when the dry
 * run shows a wrong pairing.
 *
 * Safety: nothing is ever deleted or overwritten. "Trash" is a rename into
 * <sp>/moviedb_trash/ (an ordinary, visible folder on that drive — empty it
 * by hand; the script never looks inside it).
 * A target name that already exists is skipped and reported. One run at a
 * time (lock file). Stops, rather than guesses, when either folder is not
 * mounted.
 */

const VIDEO_RE = '/\.(mp4|mkv|wmv|avi|mov|m4v|mpg|mpeg|flv|webm|ts)$/i';

// Where trashed files go, at the top of --sp. Visible on purpose, so it is
// not forgotten; the listing skips it at the top of either drive.
const TRASH_FOLDER = 'moviedb_trash';

// First words that look like a series prefix but are not one:
// "Bang.Trickery…" is not Bang Rammed, "babes.in.pornland…" is a movie.
const LOOSE_PREFIXES = ['bang', 'babes', 'zoey', 'massage', 'bgb'];

$opts = getopt('', ['dry-run', 'sp::', 'misc::', 'min-free-gb::', 'log::']);
$dryRun = isset($opts['dry-run']);
$sp = rtrim((string) ($opts['sp'] ?? '/Volumes/SP'), '/');
$misc = rtrim((string) ($opts['misc'] ?? '/Volumes/Misc'), '/');
$minFree = (float) ($opts['min-free-gb'] ?? 50) * 1e9;
$logPath = (string) ($opts['log'] ?? (getenv('HOME') . '/Library/Logs/moviedb-sp-into-misc.jsonl'));

foreach ([$sp, $misc] as $dir) {
    if (!is_dir($dir) || @scandir($dir) === false) {
        fwrite(STDERR, "Not mounted or not readable: $dir\n");
        exit(1);
    }
}

$lock = fopen(sys_get_temp_dir() . '/moviedb-sp-into-misc.lock', 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
    fwrite(STDERR, "Another run is in progress.\n");
    exit(1);
}

/** Every video file under $root (hidden folders, symlinks and the trash folder skipped). */
function sp_misc_list(string $root): array
{
    $out = [];
    $walk = function (string $dir) use (&$walk, &$out, $root) {
        foreach (@scandir($dir) ?: [] as $entry) {
            if ($entry[0] === '.' || ($dir === $root && $entry === TRASH_FOLDER)) {
                continue;
            }
            $path = "$dir/$entry";
            if (is_link($path)) {
                continue;
            }
            if (is_dir($path)) {
                $walk($path);
                continue;
            }
            if (!preg_match(VIDEO_RE, $entry)) {
                continue;
            }
            $rel = (string) substr($dir, strlen($root) + 1);
            $out[] = [
                'top' => $rel === '' ? '' : explode('/', $rel)[0],
                'path' => $path,
                'file' => $entry,
                'size' => (int) filesize($path),
            ];
        }
    };
    $walk($root);
    return $out;
}

/** "Pure Taboo", "Puretaboo.18.03.01…" -> "puretaboo". */
function sp_misc_squash(string $text): string
{
    return strtolower(preg_replace('/[^A-Za-z0-9]/', '', $text));
}

function sp_misc_prefix(string $file): string
{
    return sp_misc_squash(explode('.', $file)[0]);
}

/** prefix => series folder name, learned from the files under --misc. */
function sp_misc_series(array $miscFiles): array
{
    $seen = [];
    foreach ($miscFiles as $f) {
        if ($f['top'] !== '') {
            $prefix = sp_misc_prefix($f['file']);
            $seen[$prefix][$f['top']] = ($seen[$prefix][$f['top']] ?? 0) + 1;
        }
    }
    $series = [];
    foreach ($seen as $prefix => $folders) {
        arsort($folders);
        $folder = array_key_first($folders);
        if (strlen($prefix) >= 3 && $folders[$folder] >= 3 && $folders[$folder] >= 0.8 * array_sum($folders)) {
            $series[$prefix] = $folder;
        }
    }
    foreach (array_unique(array_column($miscFiles, 'top')) as $folder) {
        if ($folder !== '') {
            $series[sp_misc_squash($folder)] ??= $folder;
        }
    }
    foreach (LOOSE_PREFIXES as $loose) {
        unset($series[$loose]);
    }
    return $series;
}

$log = $dryRun ? null : fopen($logPath, 'a');
$record = function (array $row) use ($log) {
    if ($log) {
        fwrite($log, json_encode(['at' => date('c')] + $row, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n");
        fflush($log);
    }
};

$trashDir = "$sp/" . TRASH_FOLDER;
$trash = function (string $path) use ($trashDir): ?string {
    if (!is_dir($trashDir) && !mkdir($trashDir, 0755)) {
        return null;
    }
    $name = basename($path);
    $to = "$trashDir/$name";
    for ($n = 1; file_exists($to); $n++) {
        $to = "$trashDir/" . pathinfo($name, PATHINFO_FILENAME) . " ($n)." . pathinfo($name, PATHINFO_EXTENSION);
    }
    return rename($path, $to) ? $to : null;
};

echo $dryRun ? "DRY RUN — nothing will be changed.\n" : '', "Listing $misc and $sp …\n";
$miscFiles = sp_misc_list($misc);
$spFiles = sp_misc_list($sp);
$series = sp_misc_series($miscFiles);
$miscBySize = [];
foreach ($miscFiles as $f) {
    if ($f['size'] > 0) {
        $miscBySize[$f['size']] ??= $f['path'];
    }
}
printf("%d files under %s, %d under %s, %d series prefixes.\n\n", count($miscFiles), $misc, count($spFiles), $sp, count($series));

$count = ['duplicate' => 0, 'moved' => 0, 'empty' => 0, 'skipped' => 0, 'failed' => 0];
$bytes = 0;
$stopped = false;
$rel = fn(string $path) => ltrim(str_replace([$sp, $misc], ['SP', 'Misc'], $path), '/');

foreach ($spFiles as $f) {
    $src = $f['path'];

    if ($f['size'] === 0) {
        echo "EMPTY      {$rel($src)}\n";
        if (!$dryRun) {
            $to = $trash($src);
            $record(['action' => $to ? 'empty-trashed' : 'trash-failed', 'file' => $src, 'trashedTo' => $to]);
            $count[$to ? 'empty' : 'failed']++;
        } else {
            $count['empty']++;
        }
        continue;
    }

    if (isset($miscBySize[$f['size']])) {
        $kept = $miscBySize[$f['size']];
        echo "DUPLICATE  {$rel($src)}\n           = {$rel($kept)}\n";
        if (!$dryRun) {
            clearstatcache();
            $still = is_file($kept) && filesize($kept) === $f['size'] && filesize($src) === $f['size'];
            $to = $still ? $trash($src) : null;
            $record(['action' => $to ? 'duplicate-trashed' : 'duplicate-skipped', 'file' => $src, 'keptInSeries' => $kept, 'size' => $f['size'], 'trashedTo' => $to]);
            $count[$to ? 'duplicate' : 'failed']++;
        } else {
            $count['duplicate']++;
        }
        continue;
    }

    $folder = $series[sp_misc_prefix($f['file'])] ?? null;
    if ($folder === null || $stopped) {
        continue;
    }
    $dst = "$misc/$folder/{$f['file']}";
    $tmp = "$dst.partial";
    if (file_exists($dst) || file_exists($tmp)) {
        echo "SKIP       {$rel($src)}\n           name already in Misc/$folder\n";
        $record(['action' => 'move-skipped', 'file' => $src, 'why' => 'name already in the series folder', 'target' => $dst]);
        $count['skipped']++;
        continue;
    }
    if (disk_free_space("$misc/$folder") < $f['size'] + $minFree) {
        echo "STOP       $misc would drop below its free-space floor — the remaining scenes stay in $sp.\n";
        $record(['action' => 'stopped', 'why' => 'free-space floor', 'at_file' => $src]);
        $stopped = true;
        continue;
    }
    printf("MOVE       %s\n           -> Misc/%s  (%.1f GB)\n", $rel($src), $folder, $f['size'] / 1e9);
    if ($dryRun) {
        $count['moved']++;
        $bytes += $f['size'];
        continue;
    }
    exec('cp -p ' . escapeshellarg($src) . ' ' . escapeshellarg($tmp), $unused, $rc);
    clearstatcache();
    if ($rc !== 0 || !is_file($tmp) || filesize($tmp) !== $f['size'] || !rename($tmp, $dst)) {
        // Leave the original alone; park the bad copy under a name the next run won't trip over.
        if (is_file($tmp)) {
            rename($tmp, "$dst.failed-" . date('Ymd-His'));
        }
        echo "           FAILED — the original is untouched\n";
        $record(['action' => 'move-failed', 'file' => $src, 'target' => $dst]);
        $count['failed']++;
        continue;
    }
    $to = $trash($src);
    $record(['action' => 'moved', 'file' => $src, 'to' => $dst, 'size' => $f['size'], 'originalTrashedTo' => $to]);
    $count['moved']++;
    $bytes += $f['size'];
}

printf(
    "\n%s%d moved into series folders (%.1f GB), %d duplicates trashed, %d empty files trashed, %d skipped, %d failed.\n",
    $dryRun ? 'Would be: ' : '',
    $count['moved'],
    $bytes / 1e9,
    $count['duplicate'],
    $count['empty'],
    $count['skipped'],
    $count['failed']
);
if (!$dryRun) {
    echo "Trash: $trashDir\nLog:   $logPath\n";
}
exit($count['failed'] > 0 ? 1 : 0);
