<?php

// A protected period rides the pipeline as this letters-only marker, so every
// stage treats it as part of the word (and basicFunctions' periods→spaces
// sweep can't see it); normalizeFileBaseName() turns it back into a period.
if (!defined('MOVIEDB_DOT_MARKER')) {
    define('MOVIEDB_DOT_MARKER', 'MDBCASTDOTMARKER');
}

if (!function_exists('moviedb_db_title_for_base')) {
    /**
     * The database title a file base name is catalogued under: its variant
     * suffixes stripped (stripTitleVariantSuffixes), then a cast tail after a
     * volume dropped — "Title # 03 - Cast" → "Title # 03". This is the rule
     * processFilesForDB.php applies before its DB-aware numbering steps;
     * titleUpdates.php uses it to map a renamed file to its row.
     */
    function moviedb_db_title_for_base(string $base): string
    {
        $title = stripTitleVariantSuffixes($base);
        if (preg_match('/^(.*?\s+#\s+\d+)\s+-\s+/', $title, $castMatch)) {
            return trim($castMatch[1]);
        }
        if (preg_match('/^(.*?)\s+-\s+Scene_\d+/', $title, $sceneMatch)) {
            return trim($sceneMatch[1]);
        }
        return $title;
    }
}

if (!function_exists('stripTitleVariantSuffixes')) {
    /**
     * Strip " - Scene...", " - CD..." and " - Bonus..."/" Bonus..." suffixes
     * from a file base name to derive the canonical title. Shared by
     * processFilesForDB.php and refreshFilesizes.php.
     */
    function stripTitleVariantSuffixes(string $name): string
    {
        return preg_replace(
            ['/ - Scene.*/i', '/ - CD.*/i', '/ - Bonus.*| Bonus.*/i'],
            '',
            $name
        );
    }
}

if (!function_exists('moviedb_cast_drops')) {
    /**
     * What the last normalizeFileBaseName() call took OUT of the cast after
     * "Scene_N - ", so the rename modal can say so instead of a performer
     * vanishing without a word: a list of ['text' => words as they stood,
     * 'reason' => 'male' (on the male list, dropMaleCastNames) or 'unknown'
     * (after a recognized name in a dotted release tail and not a store name
     * itself, dropCastJunkTail)]. Read it right after the call; the next
     * call starts a new list. Recording only: it never changes a name.
     *
     * Kept out of an 'unknown' entry: words with no letters and frame sizes
     * (the date and resolution a release name carries behind its cast), and
     * a connector left at either end ("With", "and"). An entry with nothing
     * left is not recorded.
     */
    function moviedb_cast_drops(?string $text = null, string $reason = '', bool $reset = false): array
    {
        static $drops = [];
        if ($reset) {
            $drops = [];
        }
        if ($text !== null) {
            $words = preg_split('/\s+/u', str_replace(MOVIEDB_DOT_MARKER, '.', $text), -1, PREG_SPLIT_NO_EMPTY);
            if ($reason !== 'male') {
                $words = array_values(array_filter(
                    $words,
                    fn($w) => preg_match('/\p{L}/u', $w) && !preg_match('/^\d+[xp]\d*$/i', $w)
                ));
                $connector = '/^(?:with|and|&|feat|featuring|ft)$/i';
                while ($words && preg_match($connector, $words[0])) {
                    array_shift($words);
                }
                while ($words && preg_match($connector, end($words))) {
                    array_pop($words);
                }
            }
            if ($words) {
                $drops[] = ['text' => implode(' ', $words), 'reason' => $reason];
            }
        }
        return $drops;
    }
}

if (!function_exists('moviedb_has_dotted_release_title')) {
    /**
     * True when the title (everything before the scene marker, or the whole
     * name without one) is still in download form: words joined by periods,
     * no spaces ("Cougars.And.Cubs.Scene.1…"). Such a title was not typed by
     * the user — a release name capitalizes every word by convention — so
     * its capitals are no one's casing choice. Asked BEFORE the periods are
     * swept to spaces. A title with a space in it has been typed or already
     * normalized ("The Neighbors (Penthouse).Scene.01…") and does not count.
     */
    function moviedb_has_dotted_release_title(string $base): bool
    {
        $title = trim(preg_split('/\bscene[\s._\-]*\d/i', $base, 2)[0]);
        return preg_match('/\w\.\w/', $title) === 1 && preg_match('/\s/', $title) !== 1;
    }
}

if (!function_exists('normalizeFileBaseName')) {
    function normalizeFileBaseName(string $base, bool $respectUserCasing = false, bool $keepCastDots = false): string
    {
        moviedb_cast_drops(null, '', true);

        // respectUserCasing keeps a capital the user chose on a small word
        // ("Back To The Start"). On a dotted download title the capitals are
        // the release's, not the user's: editing such a row (adding a comma
        // to its cast, say) turned "Cougars.And.Cubs" into "Cougars And
        // Cubs", which the next scan flagged again as "Cougars and Cubs"
        // (Sean, 2026-12-26). So that title is cased as an unedited one.
        if ($respectUserCasing && moviedb_has_dotted_release_title($base)) {
            $respectUserCasing = false;
        }

        // Decided before basicFunctions sweeps the dots away: a release-style
        // dotted cast tail is the only shape dropCastJunkTail may touch, so
        // typed cast input can never be truncated mid-keystroke.
        $dottedCastTail = !$keepCastDots && moviedb_has_dotted_cast_tail($base);

        // A period the user deliberately typed into the cast field must
        // survive basicFunctions' periods→spaces sweep ("Destiny St.
        // Claire"). Only the tail after the scene marker is protected — a
        // dotted TITLE still normalizes — and the dots ride the pipeline as
        // a letters-only marker so every other stage treats them as part of
        // the word. The marker also makes the word mixed-case, so titleCase
        // leaves the user's casing alone (the flag only rides user edits).
        if ($keepCastDots) {
            $base = preg_replace_callback(
                '/^(.*?\bscene[\s._\-]*\d{1,3})(.*)$/i',
                fn($m) => $m[1] . str_replace('.', MOVIEDB_DOT_MARKER, $m[2]),
                $base,
                1
            );
        }
        // The title's abbreviation periods ("Mr. Anal", "U.S. Sluts",
        // "Analized.com") survive the sweep the same way.
        $base = protectAbbreviationDots($base);

        $base = basicFunctions($base);
        $base = titleCase($base, $respectUserCasing);
        $base = cleanupFunctions($base);
        // After cleanupFunctions, so the quality tail is already truncated and a
        // tag hidden behind it ("Scene_1 Lh 1080p") is at the real end of the
        // name; before sceneNormalization, which would otherwise promote the tag
        // into the cast position.
        $base = dropNonCastTags($base);
        $base = sceneNormalization($base);
        $base = castSeparator($base);
        // Collapse the lookup-site copy-paste echo ("Shona River Shona River
        // Bodyshot"); before castDesquash so the store logic only ever sees
        // the real name.
        $base = dropCastPasteArtifact($base);
        // Male performers never sit in the cast slot ("Scene_4 - John Fauxman,
        // Jane Doe" → "Scene_4 - Jane Doe"); before the store-backed stages
        // so a tail led by one still anchors on the name behind it.
        $base = dropMaleCastNames($base);
        // Store-backed fix for cast names missing their spaces
        // ("GinaValentina" → "Gina Valentina"); before the titleCase re-run so
        // an all-lowercase store entry still gets cased in the same pass
        $base = castDesquash($base);
        // Store-guided junk truncation ("Scene_1 - Ashley Adams Busty Teen
        // Tries Anal" → "Scene_1 - Ashley Adams") — dotted release tails
        // only; after castDesquash so squashes and commas are already fixed.
        if ($dottedCastTail) {
            $base = dropCastJunkTail($base);
        }
        // Store-backed volume marker for known numbered series ("Private
        // Tropical 37 Anal Honeymoon..." → "... # 37 - Anal Honeymoon...");
        // before the titleCase re-run so the inserted " - " gets the
        // after-dash casing.
        $base = seriesVolumeNumber($base);
        // Re-run titleCase: the " - " inserters above can start new segments
        // (e.g. "brazzers-scene-4-jane" → "brazzers - Scene_4 - Jane" needs
        // "Brazzers"), and the output must be a fixed point of the pipeline.
        $base = titleCase($base, $respectUserCasing);
        $base = finalCleanup($base);
        $base = str_replace(MOVIEDB_DOT_MARKER, '.', $base);
        // A title the catalog spells with an apostrophe gets it back
        // ("Faux Babysitters Club" → "Faux Babysitter's Club").
        $base = applyCatalogApostrophes($base);
        // Last: titles whose spelling was settled by hand override the rules.
        return applyTitleOverride($base);
    }
}

if (!function_exists('moviedb_catalog_titles')) {
    /**
     * Every title in the catalog tables (db_tables.php), read once per
     * process. [] when the database can't be reached: the catalog only ever
     * adds to what the normalizer knows, so it must never be required.
     * Passing a list replaces the catalog for this process (the harness
     * does, so it never depends on the live database).
     */
    function moviedb_catalog_titles(?array $replaceWith = null): array
    {
        static $cached = null;
        if ($replaceWith !== null) {
            $cached = array_values($replaceWith);
            moviedb_apostrophe_spellings(null, true);
            return $cached;
        }
        if ($cached !== null) {
            return $cached;
        }
        $titles = [];
        try {
            require_once __DIR__ . '/env_loader.php';
            require_once __DIR__ . '/db_tables.php';
            $config = include __DIR__ . '/config.php';
            $db = @new mysqli($config->host, $config->username, $config->pass, $config->database);
            if (!$db->connect_errno) {
                foreach (MOVIEDB_CATALOG_TABLES as $table) {
                    try {
                        $res = $db->query("SELECT title FROM `$table`");
                    } catch (Throwable $e) {
                        continue; // a database without this table
                    }
                    if ($res) {
                        while ($row = $res->fetch_row()) {
                            $titles[] = (string) $row[0];
                        }
                        $res->free();
                    }
                }
                $db->close();
            }
        } catch (Throwable $e) {
            $titles = [];
        }
        return $cached = $titles;
    }
}

if (!function_exists('moviedb_apostrophe_key')) {
    /** A title as it reads with its apostrophes left out, lowercased. */
    function moviedb_apostrophe_key(string $title): string
    {
        return mb_strtolower(str_replace(["'", "\u{2019}"], '', $title), 'UTF-8');
    }
}

if (!function_exists('moviedb_apostrophe_spellings')) {
    /**
     * apostrophe-less key => the catalog's spelling, for every base title
     * (the part before " # NN" or a Scene/CD/Bonus suffix) the catalog
     * spells with an apostrophe in ONE way only. A title catalogued both
     * ways ("Faux's Orgies # 01", "Fauxs Orgies # 10") is left out: which
     * is right is not the normalizer's call.
     */
    function moviedb_apostrophe_spellings(?array $titles = null, bool $forget = false): array
    {
        static $cached = null;
        if ($forget) {
            $cached = null; // the catalog was replaced
            return [];
        }
        $useCatalog = ($titles === null);
        if ($useCatalog) {
            if ($cached !== null) {
                return $cached;
            }
            $titles = moviedb_catalog_titles();
        }

        $spellings = []; // key => [lower(base) => base]
        foreach ($titles as $title) {
            if (!is_string($title)) {
                continue;
            }
            [$base] = moviedb_volume_parts($title);
            if ($base !== '') {
                $spellings[moviedb_apostrophe_key($base)][mb_strtolower($base, 'UTF-8')] = $base;
            }
        }
        $map = [];
        foreach ($spellings as $key => $forms) {
            if (count($forms) !== 1) {
                continue;
            }
            $only = reset($forms);
            if (str_contains($only, "'") || str_contains($only, "\u{2019}")) {
                $map[$key] = $only;
            }
        }
        if ($useCatalog) {
            $cached = $map;
        }
        return $map;
    }
}

if (!function_exists('applyCatalogApostrophes')) {
    /**
     * Give a title the apostrophes the catalog spells it with: a release
     * named "Faux.Babysitters.Club.5" arrives as "Faux Babysitters Club",
     * and no rule can tell that plural from a possessive — but the catalog
     * already holds "Faux Babysitter's Club". Whole base titles only, and
     * only the apostrophes are taken: the casing stays the normalizer's.
     * A title the catalog has never seen, or spells two ways, is untouched.
     */
    function applyCatalogApostrophes(string $name, ?array $spellings = null): string
    {
        $spellings ??= moviedb_apostrophe_spellings();
        if (!$spellings) {
            return $name;
        }
        [$base] = moviedb_volume_parts($name);
        if ($base === '' || !str_starts_with($name, $base)) {
            return $name;
        }
        $canonical = $spellings[moviedb_apostrophe_key($base)] ?? null;
        if ($canonical === null) {
            return $name;
        }

        // Walk the catalog spelling, taking its apostrophes and the name's
        // own letters.
        $letters = preg_split('//u', str_replace(["'", "\u{2019}"], '', $base), -1, PREG_SPLIT_NO_EMPTY);
        $pattern = preg_split('//u', $canonical, -1, PREG_SPLIT_NO_EMPTY);
        if ($letters === false || $pattern === false) {
            return $name;
        }
        $fixed = '';
        $i = 0;
        foreach ($pattern as $char) {
            if ($char === "'" || $char === "\u{2019}") {
                $fixed .= $char;
            } elseif (isset($letters[$i])) {
                $fixed .= $letters[$i++];
            } else {
                return $name;
            }
        }
        if ($i !== count($letters)) {
            return $name;
        }
        return $fixed . substr($name, strlen($base));
    }
}

if (!function_exists('moviedb_title_overrides')) {
    /**
     * Titles whose spelling was settled by hand, keyed by lowercase base
     * title (the part before any " # NN" or " - Scene…"). Every spelling of a
     * listed title maps to its one canonical form, which is therefore a fixed
     * point too. Real titles by necessity — this is what the rules can't know.
     */
    function moviedb_title_overrides(): array
    {
        static $map = null;
        if ($map !== null) {
            return $map;
        }

        // Kept exactly as written — the casing rules misread each one
        // (reviewed 2026-10-01): a subtitle with no dash before it, a
        // compound or phrase read as small words, a foreign phrase, or a
        // spelling that is the title itself.
        $exact = [
            'Anal.Oil.Latex.',
            'Beyond Fucked A Zombie Odyssey',
            'Break Up Blues',
            // Foreign titles keep their own casing — the rules would capitalize
            // every word (2026-10-04). A full "# NN - Subtitle" entry pins
            // just that volume (applyTitleOverride checks the full title first).
            'Das Beste aus Private Amateure',
            'Pascal le Grand Frere Pineur',
            "Le Journal d'une Debutante - Diary of a Beginner",
            'Sexo en Publico',
            'Blackout # 23 - Bis zur Maulsperre und dann ist dein Arsch dran!',
            'Blackout # 24 - Weisse Schrift aus schwarzem Stift',
            'Blackout # 25 - Gewaltige Prgel in unschuldige Kehlen versenkt',
            'Blackout # 33 - Schwarze Perlen Spermasuechtig ohne Ende',
            'Sirina # 62 - Erasitexniko Orgia se Vila Twn Voreiwn Proastiwn',
            "Teenager's Dream # 58 - Lesbo Teens Maedchen unter sich",
            // A name or a pun, not the French "de" (2026-10-04)
            'All About Isabella De Santos',
            'Life of Salma De Nora',
            'Victory Over De Feet',
            'Debbie Does Dallas The Next Generation',
            'Debbie Does Dallas The Revenge',
            'Dress Up Dolls',
            'Dress Up Teens',
            'Frigid, A Tale Of Persistence',
            'Groupies, The Music From Behind',
            'Having Sex With The In Laws',
            'Joanna Angel Gangbang As Above So Below',
            'La Cochonne Hard A La Francaise',
            'Legs Up Hose Down',
            'Orgy World The Next Level',
            'Pick Up Lines',
            'Put Up or Shut Up',
            'Ass Up Latin',
            'Star Trek The Next Generation - An XXX Parody',
            'Straight Up Anal',
            'Swing In Strike Out',
            'Throat A Cautionary Tale',
            'Up, Up and Away (1984)',
        ];

        // One title written two ways → the chosen spelling (Sean,
        // 2026-10-01): digits, except three titles that read as words; and
        // "&" vs "and" by each title's most common form.
        $spellings = [
            '2 on One' => '2 on 1',
            'Five Minutes of Fury' => '5 Minutes of Fury',
            'Five Sins' => '5 Sins',
            'Seven the Hard Way' => '7 the Hard Way',
            'Ten Little Angels' => '10 Little Angels',
            'Eighteen Candles' => '18 Candles',
            'I Got Five on It' => 'I Got 5 on It',
            'Just Over Eighteen' => 'Just Over 18',
            'Just Turned Eighteen' => 'Just Turned 18',
            '1 on 1' => 'One on One',
            '2 of a Kind' => 'Two of a Kind',
            "3's Cumpany" => "Three's Cumpany",
            'Big & Real' => 'Big and Real',
            'Big Black Dicks and Tattooed Chicks' => 'Big Black Dicks & Tattooed Chicks',
            'Brothers & Sisters' => 'Brothers and Sisters',
            'Cocks and Hookers' => 'Cocks & Hookers',
            'Fresh & Easy' => 'Fresh and Easy',
            'Friends and Lovers' => 'Friends & Lovers',
            'Hot & Dirty Group Sex' => 'Hot and Dirty Group Sex',
            'Interracial and Anal' => 'Interracial & Anal',
            'Mommy You and Me Make 3' => 'Mommy You & Me Make 3',
            'Sex & Lies' => 'Sex and Lies',
            'Shut up & Fuck Me' => 'Shut up and Fuck Me',
            'Tits & Oil' => 'Tits and Oil',
            'Young & Tight' => 'Young and Tight',
        ];

        return $map = moviedb_build_title_overrides($exact, $spellings);
    }

    /**
     * Lowercase-keyed lookup from both lists. An exact title is also keyed
     * by its period-swept form: the pipeline turns periods into spaces long
     * before applyTitleOverride() runs.
     */
    function moviedb_build_title_overrides(array $exact, array $spellings): array
    {
        $map = [];
        foreach ($exact as $title) {
            $map[mb_strtolower($title)] = $title;
            $swept = trim(preg_replace('/\s+/', ' ', str_replace('.', ' ', $title)));
            $map[mb_strtolower($swept)] = $title;
        }
        foreach ($spellings as $variant => $canonical) {
            $map[mb_strtolower($variant)] = $canonical;
            $map[mb_strtolower($canonical)] = $canonical;
        }
        return $map;
    }
}

if (!function_exists('applyTitleOverride')) {
    /**
     * Swaps a name's base title for its settled spelling, keeping everything
     * after it (" # NN", " - Scene_N - Cast"). The base is matched after the
     * rest of the pipeline has run, so "Anal Oil Latex # 01" (periods already
     * swept to spaces) still finds "Anal.Oil.Latex.". A settled full title
     * ("Blackout # 23 - Bis zur …", subtitle included) is tried first, so a
     * single volume's subtitle can be pinned.
     */
    function applyTitleOverride(string $name, ?array $overrides = null): string
    {
        $overrides ??= moviedb_title_overrides();
        $full = trim(stripTitleVariantSuffixes($name));
        $base = trim(preg_replace('/\s*# \d+.*$/', '', $full));
        foreach ([$full, $base] as $title) {
            if ($title === '' || !str_starts_with($name, $title)) {
                continue;
            }
            $canonical = $overrides[mb_strtolower($title)] ?? null;
            if ($canonical !== null) {
                return $canonical . substr($name, strlen($title));
            }
        }
        return $name;
    }
}

if (!defined('MOVIEDB_NORMALIZE_SCAN_MAX_DEPTH')) {
    // Same cap as the drive index (MOVIEDB_DRIVE_INDEX_MAX_DEPTH)
    define('MOVIEDB_NORMALIZE_SCAN_MAX_DEPTH', 4);
}

if (!function_exists('moviedb_scan_names_to_normalize')) {
    /**
     * The rename modal's file list for one directory: each regular file in it
     * with its normalized name, "path" being the file's own folder, plus
     * "castDropped" when normalizing took names out of its cast
     * (moviedb_cast_drops). Dot-files are skipped. $onlyExtensions (lowercase) narrows the list to those file
     * types — the Settings page passes the video extensions, because a
     * library folder can also hold scripts and notes ("convert_to_mp4.php")
     * that normalizing would mangle. Returns null when the directory can't be
     * listed (error_get_last() says why).
     *
     * $recursive (the Settings page) also walks subfolders, files before
     * subfolders, down to MOVIEDB_NORMALIZE_SCAN_MAX_DEPTH levels, skipping
     * what the drive index skips (dot-folders such as .Trashes, symlinks)
     * plus "duplicates" and "needs-cast": other code finds those folders by
     * exactly those names, so their files are never offered for renaming. A
     * subfolder that can't be listed is skipped, like the index does.
     */
    function moviedb_scan_names_to_normalize(string $directory, ?array $onlyExtensions = null, bool $recursive = false, int $depth = 0): ?array
    {
        $entries = @scandir($directory);
        if ($entries === false) {
            return null;
        }

        $rows = [];
        $subfolders = [];
        foreach ($entries as $fileName) {
            if ($fileName[0] === '.') {
                continue;
            }
            $fullPath = $directory . '/' . $fileName;
            if (!is_file($fullPath)) {
                if ($recursive
                    && $depth < MOVIEDB_NORMALIZE_SCAN_MAX_DEPTH
                    && is_dir($fullPath)
                    && !is_link($fullPath)
                    && strcasecmp($fileName, 'duplicates') !== 0
                    && strcasecmp($fileName, 'needs-cast') !== 0) {
                    $subfolders[] = $fullPath;
                }
                continue;
            }

            $fileExtension  = pathinfo($fileName, PATHINFO_EXTENSION);
            if ($onlyExtensions !== null
                && !in_array(strtolower($fileExtension), $onlyExtensions, true)) {
                continue;
            }
            $originalBase   = pathinfo($fileName, PATHINFO_FILENAME);
            $normalizedBase = normalizeFileBaseName($originalBase);
            $castDropped = moviedb_cast_drops();
            $needsNormalization = ($originalBase !== $normalizedBase);

            $rows[] = ($castDropped ? ['castDropped' => $castDropped] : []) + [
                'path'                => $directory,
                'originalFileName'    => $fileName,
                // Only send newFileName when we actually want to rename
                'newFileName'         => $needsNormalization
                    ? $normalizedBase . ($fileExtension ? '.' . $fileExtension : '')
                    : '',
                'fileExtension'       => $fileExtension,
                'fileNameNoExtension' => $normalizedBase,
                'needsNormalization'  => $needsNormalization,
                'status'              => $needsNormalization ? 'Needs Renaming' : '',
            ];
        }
        foreach ($subfolders as $subfolder) {
            $nested = moviedb_scan_names_to_normalize($subfolder, $onlyExtensions, true, $depth + 1);
            if ($nested !== null) {
                array_push($rows, ...$nested);
            }
        }
        return $rows;
    }
}

if (!function_exists('moviedb_volume_parts')) {
    /**
     * A base name or catalog title split around its volume number:
     * [base title, number or null, has a subtitle/cast after the number].
     * Scene/CD/Bonus suffixes are dropped first, and only the strict
     * " # NN" form with an empty or " - "-led tail counts — the same shape
     * processFilesForDB.php and the consolidation treat as a volume.
     */
    function moviedb_volume_parts(string $name): array
    {
        $title = trim(stripTitleVariantSuffixes($name));
        if (preg_match('/^(.*?)\s+#\s+(\d+)(?:\s+-\s+(.*))?$/', $title, $m)) {
            return [trim($m[1]), (int) $m[2], isset($m[3]) && trim($m[3]) !== ''];
        }
        return [$title, null, false];
    }
}

if (!function_exists('moviedb_insert_volume_01')) {
    /**
     * "Title" → "Title # 01", ahead of any Scene/CD/Bonus suffix ("Title -
     * Scene_2 - Jane" → "Title # 01 - Scene_2 - Jane") — where
     * processFilesForDB.php's renameSessionFilesAddMissing01 puts it. A
     * name that already carries a "#" number, in any spelling, is returned
     * as it is.
     */
    function moviedb_insert_volume_01(string $base): string
    {
        $title = stripTitleVariantSuffixes($base);
        $suffix = (string) substr($base, strlen($title));
        $title = rtrim($title);
        if ($title === '' || preg_match('/#\s*\d/', $title)) {
            return $base;
        }
        return $title . ' # 01' . $suffix;
    }
}

if (!function_exists('moviedb_propose_volume_01')) {
    /**
     * An unnumbered title is volume 1 once the series has numbered volumes
     * (the app's convention — processFilesForDB.php renames the file at
     * Update Database, but only when the CATALOG already holds a numbered
     * volume). This makes the rename modal propose it up front: for every
     * scanned row whose normalized title carries no number, when another
     * scanned file or a catalog title is a numbered volume of the same
     * title (case-insensitively, like the catalog's collation).
     *
     * Left alone:
     *   - a title whose only volume 1 has a subtitle ("Title # 01 -
     *     Honeymoon" with no bare "Title # 01"): that is a work of its own
     *     and does not make "Title" volume 1 (Sean, 2026-08-09);
     *   - a row whose "# 01" name another file in its folder has or is
     *     about to get. That row says so instead: `volume01Name` (the name
     *     it would have got) and `volume01TakenBy` (the on-disk name of the
     *     file that holds or is getting it), which the modal shows.
     *
     * A proposed row carries `volume01Title`, the unnumbered title the
     * proposal was made for; the modal echoes it to normalizeName.php so
     * the number survives a live preview (moviedb_apply_volume_01).
     *
     * Staging scans only: the caller opts in. In the library an unnumbered
     * file beside a "# 01" of the same name can be a different movie.
     *
     * @param array[]  $rows          moviedb_scan_names_to_normalize() rows
     * @param string[] $catalogTitles every title of the active catalog table
     */
    function moviedb_propose_volume_01(array $rows, array $catalogTitles = []): array
    {
        // lower(base title) => which volumes are known
        $known = [];
        $names = array_merge(array_column($rows, 'fileNameNoExtension'), $catalogTitles);
        foreach ($names as $name) {
            [$base, $number, $subtitled] = moviedb_volume_parts((string) $name);
            if ($number === null || $base === '') {
                continue;
            }
            $key = mb_strtolower($base, 'UTF-8');
            $known[$key] = $known[$key] ?? ['bare01' => false, 'subtitled01' => false];
            if ($number === 1) {
                $known[$key][$subtitled ? 'subtitled01' : 'bare01'] = true;
            }
        }
        if (!$known) {
            return $rows;
        }

        // Names in use per folder — what is on disk now and what each file
        // is about to be called — each mapped to the on-disk name of the
        // file that has or gets it.
        $fullName = fn(string $base, string $ext) => mb_strtolower($base . ($ext !== '' ? '.' . $ext : ''), 'UTF-8');
        $taken = [];
        foreach ($rows as $row) {
            $taken[$row['path']][mb_strtolower($row['originalFileName'], 'UTF-8')] = $row['originalFileName'];
            $taken[$row['path']][$fullName($row['fileNameNoExtension'], $row['fileExtension'])] = $row['originalFileName'];
        }

        foreach ($rows as &$row) {
            [$base, $number] = moviedb_volume_parts($row['fileNameNoExtension']);
            if ($number !== null || $base === '') {
                continue;
            }
            $series = $known[mb_strtolower($base, 'UTF-8')] ?? null;
            if ($series === null || ($series['subtitled01'] && !$series['bare01'])) {
                continue;
            }
            $newBase = moviedb_insert_volume_01($row['fileNameNoExtension']);
            if ($newBase === $row['fileNameNoExtension']) {
                continue;
            }
            $newName = $newBase . ($row['fileExtension'] !== '' ? '.' . $row['fileExtension'] : '');
            $key = $fullName($newBase, $row['fileExtension']);
            if (isset($taken[$row['path']][$key])) {
                $row['volume01Name'] = $newName;
                $row['volume01TakenBy'] = $taken[$row['path']][$key];
                continue;
            }
            $taken[$row['path']][$key] = $row['originalFileName'];

            $row['fileNameNoExtension'] = $newBase;
            $row['newFileName'] = $newName;
            $row['needsNormalization'] = true;
            $row['status'] = 'Needs Renaming';
            $row['volume01Title'] = $base;
        }
        unset($row);

        return $rows;
    }
}

if (!function_exists('moviedb_apply_volume_01')) {
    /**
     * The live-preview half of moviedb_propose_volume_01: number a
     * normalized name while its title is still the one the scan proposed
     * "# 01" for. Editing the title to anything else (or typing a number)
     * takes the name out of the proposal.
     */
    function moviedb_apply_volume_01(string $normalized, string $volume01Title): string
    {
        [$base, $number] = moviedb_volume_parts($normalized);
        if ($number !== null || $volume01Title === ''
            || mb_strtolower($base, 'UTF-8') !== mb_strtolower(trim($volume01Title), 'UTF-8')) {
            return $normalized;
        }
        return moviedb_insert_volume_01($normalized);
    }
}

if (!function_exists('protectAbbreviationDots')) {
    /**
     * Periods that belong to the title rather than separate its words (Sean,
     * 2026-10-04), swapped for MOVIEDB_DOT_MARKER ahead of basicFunctions'
     * periods→spaces sweep and cased here, since titleCase leaves a word
     * holding the marker alone:
     *   - a web address: "Analized.Com" → "Analized.com" (.com/.net/.org);
     *   - an honorific: "Mr. Anal", "St. Valentine's", "Mrs." — also when
     *     glued ("Mr.Marcus" → "Mr. Marcus") and added when missing
     *     ("Dr Ava's" → "Dr. Ava's"; title-case or lowercase only, so an
     *     all-caps "MS"/"DR" is left alone);
     *   - dotted initials in a spaced title: "U.S. Sluts", "L.A.", "The
     *     J.O.B". In a fully dotted release name ("Lost.In.L.A.2") those
     *     dots can't be told from separators, so they still sweep;
     *   - an ellipsis ending a word before a space or the end: "Mmm...".
     * Title only: a cast tail's periods are castDesquash's store-backed call
     * (and keepCastDots'), so the part from "Scene_N" on is untouched.
     */
    function protectAbbreviationDots(string $name): string
    {
        // The /u patterns return null on invalid UTF-8; never blank a name
        if (!mb_check_encoding($name, 'UTF-8')) {
            return $name;
        }
        $tail = '';
        if (preg_match('/\bscene[\s._\-]*\d{1,3}/i', $name, $m, PREG_OFFSET_CAPTURE)) {
            $tail = substr($name, $m[0][1]);
            $name = substr($name, 0, $m[0][1]);
        }
        $dot = MOVIEDB_DOT_MARKER;

        // An ellipsis in a spaced title ("Mmm... Foot Lickin' Good!", "Shove
        // It Up My... # 01"); swept, its three spaces became a " - " break
        $name = preg_replace('/(?<=\p{L})\.{3}(?=\s|$)/u', str_repeat($dot, 3), $name);

        $capitalize = fn(string $w) => mb_strtoupper(mb_substr($w, 0, 1)) . mb_substr($w, 1);

        $name = preg_replace_callback(
            '/(?<![\p{L}\d])([\p{L}\d][\p{L}\d\-]*)\.(com|net|org)(?![\p{L}\d])/iu',
            fn($m) => ($m[1] === mb_strtolower($m[1]) ? $capitalize($m[1]) : $m[1])
                . $dot . strtolower($m[2]),
            $name
        );

        $honorific = fn($m) => ucfirst(strtolower($m[1])) . $dot . ' ';
        $name = preg_replace_callback(
            '/(?<![\p{L}\d\'’])(mr|mrs|ms|dr|st|jr|sr)\.\s*(?=\p{L})/iu',
            $honorific,
            $name
        );
        $name = preg_replace_callback(
            '/(?<![\p{L}\d\'’.])(Mr|Mrs|Ms|Dr|St|Jr|Sr|mr|mrs|ms|dr|st|jr|sr)\s+(?=\p{L})/u',
            $honorific,
            $name
        );

        $name = preg_replace_callback(
            '/(?<![\p{L}\d.])((?:\p{L}\.)+\p{L})(\.?)(?=[\s,)\-#]|$)/u',
            fn($m) => str_replace('.', $dot, mb_strtoupper($m[1])) . ($m[2] === '' ? '' : $dot),
            $name
        );

        return $name . $tail;
    }
}

// Shared filename normalization helpers.
// Used by checkFileNamesToNormalize.php, etc.

if (!function_exists('restoreUnderscoreApostrophes')) {
    /**
     * An apostrophe that arrived as an underscore: "Rocco_s Perfect Slaves"
     * → "Rocco's Perfect Slaves", "Don_t Tell" → "Don't Tell", "I_m" →
     * "I'm". Left as an underscore it becomes a space and the suffix a word
     * of its own ("Rocco S Perfect Slaves").
     *
     * Only the endings an apostrophe really has, each after the words that
     * take it:
     *   _s            any word or number ("Whore_s", "80_s")
     *   _t            a word ending in n ("Don_t", "Isn_t", "Couldn_t")
     *   _m            "I"
     *   _d, _ll       a pronoun ("She_ll", "They_d")
     *   _re           "You", "We", "They", "Who"
     *   _ve           those, "I", and "Should"/"Could"/"Would"/"Might"/"Must"
     * and only when the ending is lowercase, or the whole word is capitals
     * ("ROCCO_S"). A capital on its own stays an initial ("Jane_S_Doe").
     */
    function restoreUnderscoreApostrophes(string $name): string
    {
        if (strpos($name, '_') === false) {
            return $name;
        }
        $pronouns = ['i', 'you', 'he', 'she', 'we', 'they', 'it', 'who', 'that', 'there'];
        $takes = [
            'd'  => $pronouns,
            'll' => $pronouns,
            're' => ['you', 'we', 'they', 'who'],
            've' => ['i', 'you', 'we', 'they', 'who', 'should', 'could', 'would', 'might', 'must'],
            'm'  => ['i'],
        ];

        return preg_replace_callback(
            '/([A-Za-z][A-Za-z\d]*|\d+)_(s|t|m|d|ll|re|ve)(?![A-Za-z\d])/i',
            function ($m) use ($takes) {
                [$whole, $word, $ending] = $m;
                $lowerEnding = strtolower($ending);
                if ($ending !== $lowerEnding
                    && !($ending === strtoupper($ending) && strlen($word) >= 2 && $word === strtoupper($word) && !ctype_digit($word))) {
                    return $whole;
                }
                $lowerWord = strtolower($word);
                $fits = match ($lowerEnding) {
                    's' => true,
                    't' => strlen($lowerWord) >= 3 && substr($lowerWord, -1) === 'n',
                    default => in_array($lowerWord, $takes[$lowerEnding], true),
                };
                return $fits ? $word . "'" . $ending : $whole;
            },
            $name
        );
    }
}

if (!function_exists('basicFunctions')) {
    function basicFunctions(string $fileName): string
    {
        $name = trim($fileName);

        // Periods and brackets → spaces
        $name = preg_replace('/\./', ' ', $name);
        $name = preg_replace('/\[|\]/', ' ', $name);

        // Underscores → spaces, but preserve any case of "scene_"
        $SCENE_MARKER = 'SCENETEMPXXMARKER';
        $name = preg_replace('/\bscene_/i', $SCENE_MARKER, $name);
        // Some downloads spell an apostrophe as an underscore ("Rocco_s" →
        // "Rocco's"); put it back before the underscores become spaces
        $name = restoreUnderscoreApostrophes($name);
        $name = preg_replace('/_/', ' ', $name);
        $name = str_replace($SCENE_MARKER, 'Scene_', $name);

        // Detach a name glued straight onto the scene number
        // ("Scene_2AlexGrey" → "Scene_2 AlexGrey") so the canonicalizer below
        // can see the number. Only 1-2 digits followed by an UPPERCASE letter
        // plus at least one more letter: real scene numbers are 1-2 digits,
        // and the guards keep quality tags glued ("Scene 720p", "Scene_4K").
        // (?i:) scopes the insensitivity to the word "scene" so [A-Z] stays
        // strict. All-lowercase glue ("scene_2alexgrey") is left for
        // castDesquash, which can consult the cast store.
        $name = preg_replace('/\b((?i:scene)[\s_\-]*\d{1,2})(?=[A-Z][A-Za-z])/', '$1 ', $name);

        // Canonicalize any "scene<sep>N" ("Scene 1", "Scene-1", "Scene1") → "Scene_1".
        // The trailing \b keeps digit-leading quality tags out ("Scene 1080p"),
        // leading zeros are stripped ("Scene 01" → "Scene_1"), and 4-digit
        // years stay years ("Crime Scene 1999").
        $name = preg_replace_callback('/\bscene[\s_\-]*(\d+)\b/i', function ($m) {
            // A scene number is never 4+ digits — that's a year or similar.
            // Detach it from the word ("Scene_1999" → "Scene 1999") but
            // leave it a plain number.
            if (strlen($m[1]) >= 4) {
                return preg_replace('/[\s_\-]+/', ' ', $m[0]);
            }
            return 'Scene_' . (int)$m[1];
        }, $name);

        // Triple spaces → " - "
        $name = preg_replace('/\s{3}/', ' - ', $name);

        // Collapse multiple spaces
        $name = preg_replace('/\s+/', ' ', $name);

        // Multiple periods → single
        $name = preg_replace('/\.+/', '.', $name);

        // Leading periods removed
        $name = preg_replace('/^\.+/', '', $name);

        return trim($name);
    }
}

if (!function_exists('trimReleaseJunk')) {
    /**
     * Truncate the release-junk tail (quality/codec markers, bare trailing
     * resolutions, and the separator they dangle). Extracted from
     * cleanupFunctions so dropNonCastTags can ask the same question it does —
     * "where does the real name end?" — without duplicating the marker list.
     *
     * Always returns a PREFIX of its input; dropNonCastTags relies on that to
     * splice the untouched tail back on.
     */
    function trimReleaseJunk(string $name): string
    {
        // Truncate at the first quality/codec/release-type marker — anything
        // past these (e.g. release-group tags like "-P0RNL0V3R", "-KTR") is junk.
        // Optionally consumes " XXX " when it appears as the junk-anchor right
        // before a quality marker, so titles that legitimately contain "XXX"
        // (e.g. "XXX Adventures", "Adventures in XXX") are preserved when no
        // quality marker follows.
        $name = preg_replace(
            '/(?:\s*\bXXX\b\s+)?\b(?:2160p|4k|1080p|720p|480p|360p|DVDRip|h264|x264|WEBRip|WEB[\s\-]*DL|FHD|MP4|xvid|\d{3,4}x\d{3,4})\b.*/i',
            '',
            $name
        );
        // A frame size ("1280x720", in the list above) usually trails the
        // release date: "Scene.03.2015.02.23.1280x720.HD.720p". With a store
        // name in the cast slot dropCastJunkTail sweeps the date away, but a
        // cast-less scene (or one whose names the store doesn't know) kept
        // "Scene_3 2015 02 23". A full date ending the name after a scene
        // number is never a cast, so it goes here — only there: a clip named
        // by its date alone keeps it.
        $name = preg_replace(
            '/(\bScene[\s_]*\d{1,3}\b.*?)[\s\-]+(?:19|20)\d\d[\s.\-](?:0[1-9]|1[0-2])[\s.\-](?:0[1-9]|[12]\d|3[01])\s*$/i',
            '$1',
            $name
        );
        // Bare trailing resolution numbers ("..._1080", "... 720") are junk
        // too — the quality list above only catches the "p"-suffixed forms.
        // \s*$ tolerates the trailing space the truncation above leaves, and
        // (?<!#) keeps "# 720"-style series indexes intact.
        $name = preg_replace('/(?<!#)(?:\s+(?:2160|1080|720|480|360))+\s*$/', '', $name);

        // Drop dangling separators that the truncation may leave behind.
        return rtrim($name, " \t\n\r\0\x0B-._");
    }
}

if (!function_exists('dropNonCastTags')) {
    /**
     * Drop a known non-cast tag trailing the scene number ("Scene_1 Lh" →
     * "Scene_1"). Left in place it reaches sceneNormalization, which promotes
     * it into the cast position ("Scene_1 - Lh") — worse than leaving it,
     * because the Add Cast tab then counts the file as already having cast.
     *
     * Deliberately a list, never a heuristic: tags match whole and only as the
     * last thing in the name. So "Scene_1 Lhotse" is a cast name, and
     * "Scene_1 Lh - Jane Doe" keeps its Lh because it isn't the tail. Add
     * spellings here rather than loosening the match.
     *
     * Casing is ignored: the same file arrives as "Scene_1 Lh" or as the dotted
     * release form "scene.1.lh", and the library has no performer whose whole
     * name is a listed tag in any casing.
     */
    function dropNonCastTags(string $fileName): string
    {
        $NON_CAST_TAGS = ['Lh'];
        if (!$NON_CAST_TAGS) {
            return $fileName; // an empty alternation would match everything
        }

        $tags = implode('|', array_map(fn($t) => preg_quote($t, '/'), $NON_CAST_TAGS));

        return preg_replace('/(\bScene_\d+)\s+(?:' . $tags . ')$/i', '$1', $fileName);
    }
}

if (!function_exists('titleCase')) {
    function titleCase(string $fileName, bool $respectUserCasing = false): string
    {
        $delimiters = [' '];

        // Words that should be lowercase *unless first word*
        $lowercaseExceptions = [
            'the',
            'a',
            'an',
            'and',
            'as',
            'at',
            'be',
            'but',
            'by',
            'for',
            'in',
            'it',
            'is',
            'of',
            'off',
            'on',
            'or',
            'per',
            'to',
            'up',
            'via',
            'with',
            'vs',
        ];

        // Lowercase like the words above, but in the title only — the French
        // / Spanish "de" ("Chicas de Porno", "Le Retour de Marilyn"). A cast
        // name keeps its capital ("Anna De Ville"), so from the first Scene_N
        // on these are ordinary words. "la"/"le" stay out: "Lost in LA".
        $titleOnlyLowercase = ['de', 'du', 'des'];

        // Words that should always be ALL CAPS
        $uppercaseExceptions = ['BBC', 'CD', 'MILF', 'XXX', 'AJ'];

        // Words that have special mixed casing
        $mixedCaseExceptions = [
            'labeau'  => 'LaBeau',
            'deville' => 'DeVille',
            // cleanupFunctions emits " vs. "; keep it lowercase when
            // titleCase re-runs after cleanup.
            'vs.'     => 'vs.',
        ];

        $result = $fileName;

        foreach ($delimiters as $delimiter) {
            $words = explode($delimiter, $result);
            $originalWords = $words;
            $castStart = count($words);
            foreach ($words as $i => $word) {
                if (preg_match('/^Scene_\d/i', $word)) {
                    $castStart = $i;
                    break;
                }
            }

            foreach ($words as $i => $word) {
                $original   = $word;
                $lower      = mb_strtolower($original, 'UTF-8');
                $upper      = mb_strtoupper($original, 'UTF-8');
                $isAllLower = ($original === $lower);
                $isTitleOnlySmall = $i < $castStart && in_array($lower, $titleOnlyLowercase, true);
                $isSmallWord = $isTitleOnlySmall || in_array($lower, $lowercaseExceptions, true);

                // 1) Mixed-case special words
                if (isset($mixedCaseExceptions[$lower])) {
                    $words[$i] = $mixedCaseExceptions[$lower];
                    continue;
                }

                // 2) Always-uppercase acronyms
                if (in_array($upper, $uppercaseExceptions, true)) {
                    $words[$i] = $upper;
                    continue;
                }

                // 3) If the word is NOT all-lowercase and NOT a "small word", assume user chose the case.
                //    A user-edited name keeps capitalized small words too ("Back To The Start").
                if (!$isAllLower) {
                    // ...except a title-only word: a capital "De" kept here
                    // would be re-flagged by the next default-mode scan
                    if (($respectUserCasing && !$isTitleOnlySmall) || !$isSmallWord) {
                        $words[$i] = $original;
                        continue;
                    }
                }

                // 4) Small words: lowercase, unless first or last in their
                //    segment — normal title case capitalizes both ends ("All
                //    Filled Up # 01", "Scene_1 - Laura A"). A segment starts
                //    after "-" and ends before "-", a "# NN" volume marker, or a
                //    "(...)" tag. In both modes: a lowercase "and" is a casing
                //    choice too, and skipping this for user edits capitalized it
                //    ("Married And Available").
                $prevWord = $words[$i - 1] ?? null;
                $nextWord = $words[$i + 1] ?? null;
                $isLastInSegment = $nextWord === null
                    || $nextWord === '-'
                    || str_starts_with($nextWord, '#')
                    || str_starts_with($nextWord, '(');
                // A capital "A" spelled out beside another single capital
                // ("L A Stories", "A N A L") is an initial, not the article.
                // "I" doesn't count: "Am I A Slut" is the article.
                $isSpelledInitial = $original === 'A' && (
                    preg_match('/^[B-HJ-Z]$/', $originalWords[$i - 1] ?? '')
                    || preg_match('/^[B-HJ-Z]$/', $originalWords[$i + 1] ?? '')
                );
                if (
                    $i > 0 &&
                    !$isLastInSegment &&
                    !$isSpelledInitial &&
                    $isSmallWord &&
                    $prevWord !== '-'
                ) {
                    $words[$i] = $lower;
                    continue;
                }

                // 5) Normal Title Case for all-lower words
                $firstChar = mb_substr($lower, 0, 1, 'UTF-8');
                $rest      = mb_substr($lower, 1, null, 'UTF-8');
                $words[$i] = mb_strtoupper($firstChar, 'UTF-8') . $rest;
            }

            $result = implode($delimiter, $words);
        }

        return restoreFixedCasePhrases($result);
    }
}

if (!function_exists('restoreFixedCasePhrases')) {
    /**
     * Phrases whose capitals the small-word rule would wrongly drop — a
     * compound or a letter, not a preposition or article ("Strap On
     * Lesbians", "Oiled Up Anal", "Straight A Students", "The A Cup Girls")
     * — and an article opening an undashed parody subtitle ("Sherlock A XXX
     * Parody"). Each was a reviewed false positive of the 2026-10-01 casing
     * clean-up, and every library title containing one reads that way.
     * Deliberately absent: "Straight Up" ("Straight up the Pipe" is a
     * preposition) and a bare "A Parody" ("This Is a Parody").
     */
    function restoreFixedCasePhrases(string $name): string
    {
        $phrases = [
            'Strap On', 'Oiled Up', 'Inked Up', 'Dressed Up', 'Pin Up',
            'Hands On', 'Pissed Off', 'Straight A', 'Grade A', 'A Cup', 'Letter A',
        ];
        foreach ($phrases as $phrase) {
            $pattern = str_replace(' ', '\s+', preg_quote($phrase, '/'));
            $name = preg_replace('/\b' . $pattern . '\b/i', $phrase, $name);
        }
        // "… A XXX Parody", "… An XXX Porn Parody", "… A Dreamzone XXX Parody"
        return preg_replace_callback(
            '/\b(a|an|the)(?=(?:\s+(?:XXX|Porn|Hardcore|DP|Dreamzone)){1,2}\s+Parody\b)/i',
            fn($m) => ucfirst(strtolower($m[1])),
            $name
        );
    }
}

if (!function_exists('cleanupFunctions')) {
    function cleanupFunctions(string $fileName): string
    {
        $name = trim($fileName);

        // Truncate the quality/codec/release-type tail and the separator it
        // dangles. Shared with dropNonCastTags, which needs the same answer to
        // find the real end of the name.
        $name = trimReleaseJunk($name);

        // A title-internal "XXX <article> …" tail is a subtitle (Axel Braun
        // style: "Snow White XXX An Axel Braun Parody" → "Snow White XXX -
        // An Axel Braun Parody"): set it off with " - " and capitalize the
        // article. Other mid-title XXX ("My XXX Secretary", "Ghostbusters
        // XXX Parody") stays inline; leading/trailing XXX is left alone.
        // [\s-]+ before XXX also catches hyphen-glued forms ("Scene_1-XXX An
        // …"), which would otherwise only be split on a later pass.
        $name = preg_replace_callback(
            '/(?<=\S)[\s\-]+XXX\s+(a|an|the)\s+(?=\S)/i',
            fn($m) => ' XXX - ' . ucfirst(strtolower($m[1])) . ' ',
            $name
        );

        // Remaining formatting (run on whatever survives the truncation)
        $patterns = [
            '/(\s+)vs(\s+)/i',  // normalize spacing around "vs"
            // (?![a-z]) keeps words that merely start with disc/disk intact
            // ("Disco Nights", "Diskette") while still matching glued digits
            // ("Disc1")
            '/\bdisc(?![a-z])/i',
            '/\bdisk(?![a-z])/i',
            '/\bcd\b/i',
            '/\b(\s|\.)cd/i',
        ];

        $replacements = [
            // "vs" spacing:
            ' vs. ',
            // disc / disk / cd variants:
            'CD',
            'CD',
            'CD',
            ' - CD',
        ];

        $name = preg_replace($patterns, $replacements, $name);
        $name = trim($name);

        // Canonical disc form is " - CD<n>" glued, leading zeros stripped
        // ("Disc 1" → " - CD1") — run before the volume-number rules below so
        // the disc number is never rewritten to "# 01". Also self-heals names
        // a previous pass mangled ("CD # 01" → "CD1").
        $name = preg_replace_callback(
            '/(?:\s*-\s*)?\bCD\s*[.#]?\s*0*(\d{1,2})\b/',
            fn($m) => ' - CD' . $m[1],
            $name
        );

        // A '#' glued to the preceding word gets its space back — both the
        // raw form ("Natural#28") and names a previous pass half-fixed
        // ("Natural# 28"). Digits must follow, so titles like "C# Minor"
        // are left alone.
        $name = preg_replace('/(?<=\w)#(?=\s*\d)/', ' #', $name);

        // "#07" or "#   07" → "# 07"; "#1" → "# 01"
        $name = preg_replace_callback('/#\s*(\d+)/', function ($matches) {
            $number = $matches[1];
            if (strlen($number) === 1) {
                $number = '0' . $number;
            }
            return '# ' . $number;
        }, $name);

        // Handle "Vol4", "Vol 4", "Vol.4", "Vol#4", "Vol #4"
        $name = preg_replace_callback(
            '/\bVol\.?\s*#?\s*(\d+)\b/i',
            function ($matches) {
                $number = $matches[1];
                if (strlen($number) === 1) {
                    $number = '0' . $number;
                }
                return '# ' . $number;
            },
            $name
        );
        // The volume rules below turn a number into "# NN". Two kinds of number
        // are part of the title instead (Sean, 2026-10-01): an age after
        // Barely/Just/Turned/Over/Only/Legal ("They're Barely 18", "Over 40" —
        // 18 and up, so "Bent Over 2" is still volume 2), and anything after
        // "Than" ("2 Heads Are Better Than 1"). Titles whose number is simply
        // part of the name ("Kill Code 87") are masked for the duration.
        $notVolume = '(?<!# )(?<!Scene_)\b'
            . '(?!(?<=\bBarely |\bJust |\bTurned |\bOver |\bOnly |\bLegal )(?:1[89]|[2-9]\d)\b)'
            . '(?<!\bThan )';
        $name = protectTitleNumbers($name);

        // Numbers before a parenthetical suffix:
        $name = preg_replace_callback(
            '/' . $notVolume . '(\d{1,3})\b(?=\s*\()/i',
            function ($matches) {
                $number = $matches[1];
                if (strlen($number) === 1) {
                    $number = '0' . $number;
                }
                return '# ' . $number;
            },
            $name
        );
        // Ensure " - " before Scene_N: "Title Scene_1" / "Title-Scene_1" /
        // "Title, Scene_1" → "Title - Scene_1". Requires an actual separator
        // (spaces/dashes, optionally led by a comma) preceded by a word-ish
        // char, so glued text ("Obscene_1") and parenthesized forms
        // ("(Scene_1)") are left alone.
        $name = preg_replace('/(?<=[\w)])\s*(?:,[\s\-]*|[\s\-]+)Scene_(?=\d)/', ' - Scene_', $name);

        // Numbers ending a segment, when a Scene_N segment follows — directly
        // ("Title 2 - Scene_1") or past a subtitle ("Mountain Crush 2 -
        // Snowbunnies - Scene_1" → "Mountain Crush # 02 - Snowbunnies - …").
        // The Scene_ requirement keeps full-movie names alone: "Just 18 -
        // Pussycat Teens", "Fornication 101 - 2nd Semester", "Sinners - Club
        // 18 - Teenie Toys" are titles, not volume numbers (live-corpus
        // sweep, 2026-08-30). Scene numbers themselves are glued to their
        // underscore, so \b never matches them.
        $name = preg_replace_callback(
            '/' . $notVolume . '(\d+)(?=\s+-\s.*\bScene_\d)/i',
            function ($matches) {
                $number = $matches[1];

                // 4+-digit numbers are years etc., never series indexes
                if (strlen($number) >= 4) {
                    return $number;
                }

                if (strlen($number) === 1) {
                    $number = '0' . $number;
                }
                return '# ' . $number;
            },
            $name
        );

        // Trailing numbers at the end (but not already "# " and not part of Scene_)
        $name = preg_replace_callback(
            '/' . $notVolume . '(\d+)\b$/i',
            function ($matches) {
                $number = $matches[1];

                // 4+-digit numbers are years etc., never series indexes
                if (strlen($number) >= 4) {
                    return $number;
                }

                if (strlen($number) === 1) {
                    $number = '0' . $number;
                }
                return '# ' . $number;
            },
            $name
        );

        // Ensure no redundant "# #"
        $name = preg_replace('/#\s+#/', '# ', $name);

        return trim(unprotectTitleNumbers($name));
    }
}

if (!function_exists('protectTitleNumbers')) {
    /**
     * Titles whose number is part of the name, never a volume (Sean,
     * 2026-10-01). Hand-listed: nothing distinguishes "Kill Code 87" from
     * "Mountain Crush 2" except knowing the title.
     */
    function moviedb_numbered_titles(): array
    {
        // A year, not a volume (Sean, 2026-10-04): "Class of 88", "Jenna 95",
        // "Debbie Does Dallas 99" (1999) — none of them is a numbered series
        return [
            'Kill Code 87', 'Debbie Class of 88', 'Jenna 95',
            'Debbie Does Dallas 99', 'Debbie 99', 'Circa 82',
        ];
    }

    /**
     * Glues a marker to each listed title's number so the volume rules'
     * \b(\d+) can't see it; unprotectTitleNumbers() takes it back off.
     */
    function protectTitleNumbers(string $name, ?array $titles = null): string
    {
        foreach ($titles ?? moviedb_numbered_titles() as $title) {
            if (!preg_match('/^(.*\D)(\d+)$/', $title, $m)) {
                continue;
            }
            $words = str_replace(' ', '\s+', preg_quote($m[1], '/'));
            $name = preg_replace(
                '/\b(' . $words . ')' . $m[2] . '\b/i',
                '${1}MDBKEEPNUM' . $m[2],
                $name
            );
        }
        return $name;
    }

    function unprotectTitleNumbers(string $name): string
    {
        return str_replace('MDBKEEPNUM', '', $name);
    }
}

if (!function_exists('sceneNormalization')) {
    function sceneNormalization(string $fileName): string
    {
        // Ensure " - " between Scene_N and a following name:
        // "Scene_1 Title" / "Scene_1-Title" → "Scene_1 - Title". The first
        // letter after the dash is uppercased ("Scene_2 with Jane" →
        // "Scene_2 - With Jane") to match titleCase's after-dash convention —
        // otherwise a second normalization pass would change the name again.
        return preg_replace_callback(
            '/(Scene_\d+)(?:\s*-\s*|\s+)(\p{L})/u',
            fn($m) => $m[1] . ' - ' . mb_strtoupper($m[2], 'UTF-8'),
            $fileName
        );
    }
}

if (!function_exists('castSeparator')) {
    function castSeparator(string $fileName): string
    {
        // After "Scene_N - ", treat " and " / " & " as a cast-member separator and turn it into ", ".
        // Only applies to the segment after Scene_N so titles containing "and" or "&" are untouched
        // ("The Busty & Bushy Cougar & Her Prey - Scene_1 - Chanel Preston").
        if (preg_match('/Scene_\d+\s+-\s+/i', $fileName, $m, PREG_OFFSET_CAPTURE)) {
            $offset = $m[0][1] + strlen($m[0][0]);
            $before = substr($fileName, 0, $offset);
            $after  = substr($fileName, $offset);
            // Absorb an optional preceding comma and repeated joins so
            // "Jane, and Kira" / "Jane and and Kira" / "Jane & and Kira"
            // collapse to "Jane, Kira" in one pass. Global, so a mixed chain
            // ("Ann and Bea & Cara") fully collapses in that same pass.
            $after  = preg_replace('/(?:\s*,)?(?:\s+(?:and|&))+\s+/i', ', ', $after);
            return $before . $after;
        }
        return $fileName;
    }
}

if (!function_exists('dropCastPasteArtifact')) {
    /**
     * Collapse the copy-paste echo the cast lookup sites produce: selecting a
     * performer's name also grabs their photo's alt text, so the clipboard
     * carries "<Name> <Name> Bodyshot". Only the doubled-name form is touched
     * — the repetition is the evidence that "Bodyshot" is alt text and not a
     * surname ("Jane Bodyshot" alone is left alone) — and only in the cast
     * segment after "Scene_N - ", like every other cast rule. The optional
     * comma absorbs the client tidier's segmentation, which may have split
     * the echo into "Name, Name Bodyshot" before the server sees it.
     */
    function dropCastPasteArtifact(string $fileName): string
    {
        if (!preg_match('/Scene_\d+\s+-\s+/i', $fileName, $m, PREG_OFFSET_CAPTURE)) {
            return $fileName;
        }
        $offset = $m[0][1] + strlen($m[0][0]);
        $before = substr($fileName, 0, $offset);
        $after  = substr($fileName, $offset);
        $after  = preg_replace('/(\S(?:[^,]*\S)?)\s*,?\s+\1\s+Bodyshot\b/iu', '$1', $after);
        return $before . $after;
    }
}

if (!function_exists('dropMaleCastNames')) {
    /**
     * Drop listed male performers from the cast after "Scene_N - " (Sean,
     * 2026-12-20: the cast slot names the women). The list is
     * server/cast_names_male.json, edited on the Settings page; names match
     * whole words, ignoring case and periods ("Mr. Pete" covers "Mr Pete").
     *
     *   "Scene_2 - John Fauxman, Jane Doe"   → "Scene_2 - Jane Doe"
     *   "Scene_3 - Nat Fauxman Jane Doe"     → "Scene_3 - Jane Doe"
     *   "Scene_4 - John Fauxman, Nat Fauxman" → "Scene_4"  (back to Add Cast)
     *
     * A one-word entry ("Fauxlon") goes wherever it stands in the cast,
     * including inside an unseparated run ("Scene_2 - Fauxlon Jane Doe Kira
     * Mock" → "Jane Doe Kira Mock") — Sean, 2026-12-26: a listed man is a
     * listed man. Until then it only matched a whole comma part, so a
     * dotted release name kept him and, with an unknown word leading the
     * run, the names behind him were never split. The one guard: a word
     * that belongs to a cast-file name of 2+ words starting there stays
     * with it ("Fauxlon Mock King", $vocab as for castDesquash). A woman
     * not yet in the cast file whose name contains a one-word entry loses
     * that word; the rename modal says so (moviedb_cast_drops).
     * A "with"/"and" left dangling by the removal goes with it. Nothing but
     * the cast segment is read, and a name with no listed performer in it
     * comes back byte-for-byte (typed input mid-keystroke included).
     */
    function dropMaleCastNames(string $fileName, ?array $male = null, ?array $vocab = null): string
    {
        static $stored = null;
        if ($male === null) {
            if ($stored === null) {
                require_once __DIR__ . '/cast_helpers.php';
                $stored = moviedb_load_male_names();
            }
            $male = $stored;
        }
        if (!$male || !preg_match('/Scene_\d+\s+-\s+/i', $fileName, $m, PREG_OFFSET_CAPTURE)) {
            return $fileName;
        }
        require_once __DIR__ . '/cast_helpers.php';

        $keys = [];
        $maxWords = 1;
        foreach ($male as $name) {
            $key = is_string($name) ? moviedb_male_name_key($name) : '';
            if ($key !== '') {
                $keys[$key] = true;
                $maxWords = max($maxWords, substr_count($key, ' ') + 1);
            }
        }
        if (!$keys) {
            return $fileName;
        }

        $offset = $m[0][1] + strlen($m[0][0]);
        $before = substr($fileName, 0, $offset);
        $after = substr($fileName, $offset);

        [, , $fullNames, $dotRestore] = moviedb_cast_squash_map($vocab);
        $kept = [];
        $dropped = false;
        foreach (preg_split('/\s*,\s*/', $after) as $part) {
            $words = preg_split('/\s+/', trim($part), -1, PREG_SPLIT_NO_EMPTY);
            $count = count($words);
            $rest = [];
            $partDropped = false;
            for ($i = 0; $i < $count;) {
                $hit = 0;
                for ($len = min($maxWords, $count - $i); $len >= 2; $len--) {
                    if (isset($keys[moviedb_male_name_key(implode(' ', array_slice($words, $i, $len)))])) {
                        $hit = $len;
                        break;
                    }
                }
                if (!$hit && $count > 1
                    && ($known = moviedb_match_cast_name_at($words, $i, $fullNames, $dotRestore)) !== null) {
                    // A cast-file name starts here: its words are hers, even
                    // one that is also a one-word male entry.
                    array_push($rest, ...array_slice($words, $i, $known[0]));
                    $i += $known[0];
                    continue;
                }
                if (!$hit && isset($keys[moviedb_male_name_key($words[$i])])) {
                    $hit = 1;
                }
                if ($hit) {
                    moviedb_cast_drops(implode(' ', array_slice($words, $i, $hit)), 'male');
                    $i += $hit;
                    $partDropped = true;
                    continue;
                }
                $rest[] = $words[$i++];
            }
            if (!$partDropped) {
                $kept[] = $part;
                continue;
            }
            $dropped = true;
            // "Jane Doe With <him>" → "Jane Doe"; "With <him>" → nothing
            $left = preg_replace('/(?:^|\s+)(?:with|and|&)$/i', '', implode(' ', $rest));
            if ($left !== '' && !preg_match('/^(?:with|and|&)$/i', $left)) {
                $kept[] = $left;
            }
        }
        if (!$dropped) {
            return $fileName;
        }
        $kept = array_values(array_filter(array_map('trim', $kept), fn($p) => $p !== ''));

        return $kept
            ? $before . implode(', ', $kept)
            : preg_replace('/\s+-\s+$/', '', $before);
    }
}

if (!function_exists('moviedb_cast_squash_map')) {
    /**
     * Lookup tables for castDesquash, built from the cast-name store (or an
     * injected vocabulary in tests):
     *   [0] squash map: "ginavalentina" => "Gina Valentina" — only names that
     *       contain a space; a squash produced by two different names maps to
     *       null (ambiguous, never rewritten)
     *   [1] known set: every full name and every individual word of a name,
     *       lowercased — tokens found here are already valid and left alone
     *   [3] dot-restore map: "katie st ives" => "Katie St. Ives" — store
     *       names whose periods basicFunctions' periods→spaces sweep would
     *       remove, keyed by that dotless form. Abbreviation-shaped names
     *       only (every dot ends a 1-2 letter word), so a dotted-release
     *       leftover in the store ("anja.amelia") can never become a restore
     *       target; ambiguous keys (two dotted spellings, or a dotless twin
     *       already in the store) map to null and are never rewritten.
     */
    function moviedb_cast_squash_map(?array $vocab = null): array
    {
        static $cached = null;
        $useStore = ($vocab === null);
        if ($useStore) {
            if ($cached !== null) {
                return $cached;
            }
            require_once __DIR__ . '/cast_helpers.php';
            $vocab = moviedb_load_cast_store();
        }

        $squash = [];
        $known = [];
        $fullNames = [];
        $dotRestore = [];
        foreach ($vocab as $name) {
            if (!is_string($name) || $name === '') {
                continue;
            }
            $lower = mb_strtolower($name);
            $known[$lower] = true;
            $fullNames[$lower] = $name;
            foreach (explode(' ', $lower) as $word) {
                if ($word !== '') {
                    $known[$word] = true;
                }
            }
            if (strpos($name, '.') !== false) {
                preg_match_all('/(\p{L}*)\./u', $name, $runs);
                $abbrevOnly = true;
                foreach ($runs[1] as $run) {
                    $len = mb_strlen($run);
                    if ($len < 1 || $len > 2) {
                        $abbrevOnly = false;
                        break;
                    }
                }
                if ($abbrevOnly) {
                    $dotKey = trim(preg_replace('/\s+/', ' ', str_replace('.', ' ', $lower)));
                    $dotRestore[$dotKey] = array_key_exists($dotKey, $dotRestore) ? null : $name;
                }
            }
            if (strpos($name, ' ') === false) {
                continue; // a squash fix must be able to add a space
            }
            $key = str_replace(' ', '', $lower);
            $squash[$key] = array_key_exists($key, $squash) ? null : $name;
        }

        // A dotless spelling that is itself a store entry makes its dotted
        // twin ambiguous — leave both alone rather than pick a side.
        foreach ($dotRestore as $dotKey => $canonical) {
            if ($canonical !== null && isset($fullNames[$dotKey])) {
                $dotRestore[$dotKey] = null;
            }
        }

        $result = [$squash, $known, $fullNames, $dotRestore];
        if ($useStore) {
            $cached = $result;
        }
        return $result;
    }
}

if (!function_exists('moviedb_segment_cast_words')) {
    /**
     * Try to split $words into a sequence of store names (longest match
     * first, backtracking, names up to 4 words). Returns the canonical
     * names, or null when the words don't consume cleanly.
     */
    function moviedb_segment_cast_words(array $words, array $fullNames): ?array
    {
        if (!$words) {
            return [];
        }
        $n = count($words);
        for ($len = min(4, $n); $len >= 1; $len--) {
            $key = mb_strtolower(implode(' ', array_slice($words, 0, $len)));
            if (isset($fullNames[$key])) {
                $rest = moviedb_segment_cast_words(array_slice($words, $len), $fullNames);
                if ($rest !== null) {
                    return array_merge([$fullNames[$key]], $rest);
                }
            }
        }
        return null;
    }
}

if (!function_exists('moviedb_has_dotted_cast_tail')) {
    /**
     * True when the pre-pipeline base name carries a release-style dotted
     * tail after its scene marker ("Scene.1.Ashley.Adams.Busty.Teen") —
     * word-glued dots only, so a typed or pasted abbreviation period
     * ("Sami St. Clair", dot before a space) does not qualify. Must be asked
     * BEFORE basicFunctions sweeps periods to spaces. (?!\d) keeps a year
     * after "Scene" from anchoring the check ("Crime.Scene.1999").
     */
    function moviedb_has_dotted_cast_tail(string $base): bool
    {
        return preg_match('/\bscene[\s._\-]*\d{1,3}(?!\d)(.*)$/i', $base, $m) === 1
            && preg_match('/\w\.\w/', $m[1]) === 1;
    }
}

if (!function_exists('moviedb_match_cast_name_at')) {
    /**
     * Longest store name starting at word $i — 2-4 words, dotless spellings
     * resolving through the dot-restore map ("Tessa St Marrow" → "Tessa St.
     * Marrow"). Returns [wordCount, canonicalName] or null. Mononyms never
     * match: junk words are store mononyms too ("Angel", "Honey"), and the
     * client tidier's measured sweep showed one-word matches on glued
     * boundaries produce wrong filenames.
     */
    function moviedb_match_cast_name_at(array $words, int $i, array $fullNames, array $dotRestore): ?array
    {
        for ($len = min(4, count($words) - $i); $len >= 2; $len--) {
            $key = mb_strtolower(implode(' ', array_slice($words, $i, $len)));
            if (isset($fullNames[$key])) {
                return [$len, $fullNames[$key]];
            }
            if (!empty($dotRestore[$key])) {
                return [$len, $dotRestore[$key]];
            }
        }
        return null;
    }
}

if (!function_exists('moviedb_rescue_cast_names')) {
    /**
     * Scan $words from $i for 2+-word store names, skipping anything
     * unrecognized. Used by dropCastJunkTail once junk has started, so a
     * name buried in the junk survives ("With Kimmy Fabel" keeps her).
     * $skipped comes back as the runs of words it passed over, in order.
     */
    function moviedb_rescue_cast_names(array $words, int $i, array $fullNames, array $dotRestore, ?array &$skipped = null): array
    {
        $names = [];
        $skipped = [];
        $run = [];
        $n = count($words);
        while ($i < $n) {
            $hit = moviedb_match_cast_name_at($words, $i, $fullNames, $dotRestore);
            if ($hit === null) {
                $run[] = $words[$i++];
                continue;
            }
            if ($run) {
                $skipped[] = implode(' ', $run);
                $run = [];
            }
            $names[] = $hit[1];
            $i += $hit[0];
        }
        if ($run) {
            $skipped[] = implode(' ', $run);
        }
        return $names;
    }
}

if (!function_exists('dropCastJunkTail')) {
    /**
     * Drop scene-description junk trailing a recognized cast name in the
     * segment after "Scene_N - " ("Ashley Adams Busty Teen Tries Anal" →
     * "Ashley Adams"), the cast-name store as the only guide. Invoked by
     * normalizeFileBaseName solely on names moviedb_has_dotted_cast_tail
     * flagged, so typed cast input is never touched.
     *
     * Precision-first: nothing happens unless the tail STARTS with a store
     * name of 2+ words — an unknown leading name is no evidence of junk, and
     * a mononym is no anchor (see moviedb_match_cast_name_at). Once junk
     * starts, only further 2+-word store names survive, in order, comma-
     * joined; everything else is dropped — including later comma parts,
     * because castSeparator turns a junk-internal "and" into a comma
     * ("...Car, Does Anal"). A comma part BEFORE any junk that the store
     * doesn't know is kept whole: that's an "and"-joined NEW performer, left
     * for the manual edit whose rename then feeds the store.
     */
    function dropCastJunkTail(string $fileName, ?array $vocab = null): string
    {
        [, , $fullNames, $dotRestore] = moviedb_cast_squash_map($vocab);
        if (!$fullNames) {
            return $fileName;
        }
        if (!preg_match('/Scene_\d+\s+-\s+/i', $fileName, $m, PREG_OFFSET_CAPTURE)) {
            return $fileName;
        }
        $offset = $m[0][1] + strlen($m[0][0]);
        $before = substr($fileName, 0, $offset);
        $after = substr($fileName, $offset);

        $parts = array_values(array_filter(
            array_map('trim', preg_split('/\s*,\s*/', $after)),
            fn($p) => $p !== ''
        ));
        if (!$parts) {
            return $fileName;
        }

        $kept = [];
        $droppedRuns = [];
        $sawJunk = false;
        foreach ($parts as $idx => $part) {
            $words = explode(' ', $part);
            if ($sawJunk) {
                // Junk has started: the part survives only via its names.
                foreach (moviedb_rescue_cast_names($words, 0, $fullNames, $dotRestore, $skipped) as $name) {
                    $kept[] = $name;
                }
                array_push($droppedRuns, ...$skipped);
                continue;
            }
            // Fully store-recognized (mononyms allowed here — the whole part
            // consuming cleanly is the evidence): keep as typed; castDesquash
            // has already comma-split what should be split.
            if (moviedb_segment_cast_words($words, $fullNames) !== null) {
                $kept[] = $part;
                continue;
            }
            // Chain store names from the start of the part.
            $i = 0;
            $names = [];
            while (($hit = moviedb_match_cast_name_at($words, $i, $fullNames, $dotRestore)) !== null) {
                $names[] = $hit[1];
                $i += $hit[0];
            }
            if ($i >= count($words)) {
                $kept[] = $part; // consumed via dot-restore spellings: clean
                continue;
            }
            if (!$names) {
                if ($idx === 0) {
                    return $fileName; // no anchor: not a store-led cast tail
                }
                $kept[] = $part; // unknown "and"-joined name before any junk
                continue;
            }
            // Names, then junk: keep the names, rescue any store name buried
            // later in the part, drop the rest.
            $sawJunk = true;
            foreach (moviedb_rescue_cast_names($words, $i, $fullNames, $dotRestore, $skipped) as $name) {
                $names[] = $name;
            }
            array_push($droppedRuns, ...$skipped);
            $kept[] = implode(', ', $names);
        }

        if (!$sawJunk) {
            return $fileName;
        }
        // For the rename modal: say what was cut (moviedb_cast_drops).
        foreach ($droppedRuns as $run) {
            moviedb_cast_drops($run, 'unknown');
        }
        return $before . implode(', ', $kept);
    }
}

if (!function_exists('castDesquash')) {
    /**
     * Fix cast names that lost their spaces ("GinaValentina" → "Gina
     * Valentina") in the segment after "Scene_N - ", using the cast-name
     * store as the reference. Precision-first: a token is rewritten only when
     * it is at least 6 characters, is not already a store name (or a word of
     * one), and exactly one store name matches it with the spaces removed.
     */
    function castDesquash(string $fileName, ?array $vocab = null): string
    {
        [$squashMap, $known, $fullNames, $dotRestore] = moviedb_cast_squash_map($vocab);
        if (!$squashMap && !$fullNames) {
            return $fileName;
        }

        // A name glued straight onto the scene number in any casing
        // ("Scene_2alexgrey"). basicFunctions only detaches the uppercase
        // form; here the store itself is the evidence that the glue is a
        // name, so lowercase resolves too — but only on a unique match.
        $fileName = preg_replace_callback(
            '/\b(Scene_\d{1,2})(\p{L}{6,})\b/u',
            function ($m) use ($squashMap, $known, $fullNames) {
                $key = mb_strtolower($m[2]);
                if (isset($fullNames[$key])) {
                    // The blob IS a store name ("Scene_2vanity")
                    return $m[1] . ' - ' . $fullNames[$key];
                }
                if (isset($known[$key]) || !isset($squashMap[$key]) || $squashMap[$key] === null) {
                    return $m[0];
                }
                return $m[1] . ' - ' . $squashMap[$key];
            },
            $fileName
        );

        if (!preg_match('/Scene_\d+\s+-\s+/i', $fileName, $m, PREG_OFFSET_CAPTURE)) {
            return $fileName;
        }

        $offset = $m[0][1] + strlen($m[0][0]);
        $before = substr($fileName, 0, $offset);
        $after = substr($fileName, $offset);

        $after = preg_replace_callback(
            '/[^\s,]+/u',
            function ($t) use ($squashMap, $known) {
                $key = mb_strtolower($t[0]);
                if (mb_strlen($key) < 6 || isset($known[$key])) {
                    return $t[0];
                }
                return $squashMap[$key] ?? $t[0];
            },
            $after
        );

        // Second pass: restore missing commas. A comma part that is not
        // itself a store name but segments cleanly into 2+ store names
        // ("Elsa Jean Alexis Fawx") gets ", " between them. Two-word parts
        // are never split — "First Last" is almost always one performer.
        $parts = preg_split('/\s*,\s*/', $after);
        $parts = array_values(array_filter($parts, fn($p) => trim($p) !== ''));
        foreach ($parts as $i => $part) {
            $part = trim($part);
            if ($part === '') {
                continue;
            }
            $partKey = mb_strtolower($part);
            // Store spelling wins for a name whose periods the pipeline
            // removed ("Katie St Ives" → "Katie St. Ives") — the same
            // authority the store already has over squashed spellings. This
            // also makes a deliberately dotted rename a fixed point of later
            // scans, once the rename feedback has stored the name.
            if (!empty($dotRestore[$partKey])) {
                $parts[$i] = $dotRestore[$partKey];
                continue;
            }
            if (isset($fullNames[$partKey])) {
                continue;
            }
            $words = explode(' ', $part);
            if (count($words) < 3) {
                continue;
            }
            $segmented = moviedb_segment_cast_words($words, $fullNames);
            if ($segmented !== null && count($segmented) >= 2) {
                $parts[$i] = implode(', ', $segmented);
            }
        }
        $after = implode(', ', $parts);

        return $before . $after;
    }
}

if (!function_exists('moviedb_series_prefix_set')) {
    /**
     * Lowercased set of series names known to take volume numbers, derived
     * from the drive index's base titles (or an injected title list in
     * tests): every "Prefix # NN[ - Subtitle]" contributes its prefix.
     * Precision-first like the cast harvester: a prefix qualifies only with
     * at least two DISTINCT volume numbers on record, so a lone "X # 01"
     * can't turn every "X <n> ..." into a volume.
     */
    function moviedb_series_prefix_set(?array $titles = null): array
    {
        static $cached = null;
        $useStore = ($titles === null);
        if ($useStore) {
            if ($cached !== null) {
                return $cached;
            }
            $titles = [];
            $path = __DIR__ . '/drive_index.json';
            if (is_file($path)) {
                $raw = @file_get_contents($path);
                $data = $raw === false ? null : json_decode($raw, true);
                foreach (($data['entries'] ?? []) as $entry) {
                    if (isset($entry['base']) && is_string($entry['base'])) {
                        $titles[] = $entry['base'];
                    }
                }
            }
        }

        $volumes = [];
        foreach ($titles as $title) {
            if (is_string($title)
                && preg_match('/^(.*\S)\s+#\s+(\d{1,3})(?=\s|$)/', $title, $m)) {
                $volumes[mb_strtolower($m[1])][(int)$m[2]] = true;
            }
        }
        $set = [];
        foreach ($volumes as $prefix => $vols) {
            if (count($vols) >= 2) {
                $set[$prefix] = true;
            }
        }

        if ($useStore) {
            $cached = $set;
        }
        return $set;
    }
}

if (!function_exists('seriesVolumeNumber')) {
    /**
     * Insert the volume marker + subtitle break when a KNOWN numbered series
     * is followed by a bare number and more words: "Private Tropical 37 Anal
     * Honeymoon in the Tropics" → "Private Tropical # 37 - Anal Honeymoon in
     * the Tropics". A mid-name number is usually part of the title ("Anal
     * Sex 4 Dummies", "Cum in 60 Seconds" — 156 such names in the live
     * library), so nothing is rewritten unless the text before the number
     * matches a series from moviedb_series_prefix_set. Rightmost candidate
     * first, so the longest (most specific) known prefix wins.
     */
    function seriesVolumeNumber(string $fileName, ?array $seriesTitles = null): string
    {
        $series = moviedb_series_prefix_set($seriesTitles);
        if (!$series) {
            return $fileName;
        }
        // A candidate is a spaced 1-3 digit number with text after it (a
        // trailing number is the trailing-number rule's job). The separator
        // alternation absorbs an already-typed " - " so the break is never
        // doubled — spaced dashes only, or "Naughty 3-Somes" would split at
        // its glued hyphen. 4-digit years can't match: no separator splits
        // "1974".
        if (!preg_match_all('/(?<=\S)\s+(\d{1,3})(?:\s+-\s+|\s+)(?=\S)/', $fileName, $m, PREG_OFFSET_CAPTURE)) {
            return $fileName;
        }
        for ($i = count($m[1]) - 1; $i >= 0; $i--) {
            $prefix = substr($fileName, 0, $m[0][$i][1]);
            if (substr($prefix, -1) === '#') {
                continue; // the number is already a "# NN" volume
            }
            // The index holds real periods ("Mr. Anal # 13")
            if (!isset($series[mb_strtolower(str_replace(MOVIEDB_DOT_MARKER, '.', $prefix))])) {
                continue;
            }
            $rest = substr($fileName, $m[0][$i][1] + strlen($m[0][$i][0]));
            if ($rest[0] === '#') {
                continue; // "Pure 18 # 01": the marker follows — the bare
                          // number is part of the series name, not a volume
            }
            $number = $m[1][$i][0];
            if (strlen($number) === 1) {
                $number = '0' . $number;
            }
            return $prefix . ' # ' . $number . ' - ' . $rest;
        }
        return $fileName;
    }
}

if (!function_exists('finalCleanup')) {
    function finalCleanup(string $fileName): string
    {
        $fileName = trim($fileName);

        $fileName = preg_replace(
            [
                '/\s+/',  // multiple spaces
                '/\.+/',  // multiple periods
                '/^\.+/', // leading periods
            ],
            [
                ' ',
                '.',
                '',
            ],
            $fileName
        );

        // Ordinal suffixes are lowercase ("1St Time" → "1st Time"); titleCase
        // keeps any word that isn't all-lowercase, so it can't fix them
        $fileName = preg_replace_callback(
            '/\b(\d+)(st|nd|rd|th)\b/i',
            fn($m) => $m[1] . strtolower($m[2]),
            $fileName
        );

        return trim($fileName);
    }
}
