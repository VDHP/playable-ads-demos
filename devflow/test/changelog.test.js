// devflow/test/changelog.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderSection, prependChangelog, parseCommit } = require('../plugins/git-release/lib/commits');

const commits = [
    parseCommit({ hash: '17323be', subject: 'feat: QR codes for live demo links' }),
    parseCommit({ hash: '93ac54c', subject: 'fix: keep 720x1280 stage visible on tablet' }),
    parseCommit({ hash: '987b029', subject: 'Regenerate QR codes' })
];

test('renderSection: groups by section, keeps SECTION_ORDER, adds short hash', () => {
    const out = renderSection({ version: '1.0.1', date: '2026-12-29', commits });
    assert.equal(out, [
        '## [1.0.1] — 2026-12-29',
        '### Added',
        '- QR codes for live demo links (`17323be`)',
        '### Fixed',
        '- keep 720x1280 stage visible on tablet (`93ac54c`)',
        '### Changes',
        '- Regenerate QR codes (`987b029`)'
    ].join('\n'));
});

test('renderSection: empty sections are omitted', () => {
    const out = renderSection({ version: '1.0.0', date: '2026-12-29', commits: [parseCommit({ hash: 'a', subject: 'docs: readme' })] });
    assert.equal(out, ['## [1.0.0] — 2026-12-29', '### Docs', '- readme (`a`)'].join('\n'));
});

test('prependChangelog: newest entry on top, single title, keeps old body', () => {
    const first = prependChangelog('', renderSection({ version: '1.0.0', date: '2026-12-28', commits: [parseCommit({ hash: 'b', subject: 'fix: a' })] }));
    assert.ok(first.startsWith('# Changelog\n\n## [1.0.0] — 2026-12-28'));
    const second = prependChangelog(first, renderSection({ version: '1.0.1', date: '2026-12-29', commits }));
    assert.ok(second.startsWith('# Changelog\n\n## [1.0.1] — 2026-12-29'));
    assert.equal(second.match(/^# Changelog$/gm).length, 1);
    assert.ok(second.includes('## [1.0.0] — 2026-12-28'));
});
