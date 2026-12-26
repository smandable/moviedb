<?php

// Normalize a single file base name and return the result. This is the live
// preview source for the rename modal — the SAME normalizeFileBaseName()
// pipeline that checkFileNamesToNormalize.php uses, so the preview always
// matches what a rename will actually produce (single source of truth).

header('Content-Type: application/json');

require_once __DIR__ . '/normalize_helpers.php';

$input = json_decode(file_get_contents('php://input') ?: '', true);
$name = is_array($input) ? (string)($input['name'] ?? '') : '';

// When the user has hand-edited the name, preserve their casing choices.
$respectUserCasing = is_array($input) ? !empty($input['respectUserCasing']) : false;

// When the user deliberately typed a period into the cast field, keep the
// periods in the cast tail instead of sweeping them to spaces.
$keepCastDots = is_array($input) ? !empty($input['keepCastDots']) : false;

// Defensive cap — base names are short; avoid pathological regex input.
if (function_exists('mb_substr') && mb_strlen($name) > 1000) {
    $name = mb_substr($name, 0, 1000);
}

$normalized = normalizeFileBaseName($name, $respectUserCasing, $keepCastDots);
// What that took out of the cast (a listed man, or words after a known name
// in a release tail), so the modal can say so and offer to keep it.
$castDropped = moviedb_cast_drops();

// The scan proposed "# 01" for this row (moviedb_propose_volume_01): keep
// the number through the preview while the title is still that one.
$volume01Title = is_array($input) && is_string($input['volume01Title'] ?? null) ? $input['volume01Title'] : '';
if ($volume01Title !== '') {
    $normalized = moviedb_apply_volume_01($normalized, $volume01Title);
}

echo json_encode(['normalized' => $normalized, 'castDropped' => $castDropped]);
