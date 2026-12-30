// devflow/plugins/git-release/lib/commits.js — pure, no git I/O (§8.1, §8.2, §8.4)
'use strict';
const { DevflowError } = require('../../../core/errors');

const KNOWN_TYPES = new Set(['feat', 'fix', 'perf', 'refactor', 'docs', 'chore', 'test', 'build', 'ci', 'style', 'revert']);
const SECTION_BY_TYPE = { feat: 'Added', fix: 'Fixed', perf: 'Performance', refactor: 'Refactor', docs: 'Docs' };
const SECTION_ORDER = ['Added', 'Fixed', 'Performance', 'Refactor', 'Docs', 'Changes'];

const SUBJECT_RE = /^([A-Za-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/;
const BREAKING_RE = /BREAKING[ -]CHANGE:/;

function parseCommit ({ hash, subject, body = '' }) {
    const m = SUBJECT_RE.exec(subject || '');
    const rawType = m ? m[1].toLowerCase() : null;
    return {
        hash,
        type: rawType && KNOWN_TYPES.has(rawType) ? rawType : null,
        scope: m && m[2] ? m[2] : null,
        breaking: Boolean(m && m[3]) || BREAKING_RE.test(body || ''),
        summary: m ? m[4] : subject,
        subject
    };
}

function bumpFor (commits) {
    if (commits.some((c) => c.breaking)) { return 'major'; }
    if (commits.some((c) => c.type === 'feat')) { return 'minor'; }
    return 'patch';
}

function nextVersion ({ prevTag, tagPrefix, bump, hasCommits }) {
    if (!hasCommits) { return null; }
    if (!prevTag) { return '1.0.0'; }                       // §8.1: first release ignores bump
    if (!prevTag.startsWith(tagPrefix)) {
        throw new DevflowError('GIT_FAILED', `Tag "${prevTag}" không khớp prefix "${tagPrefix}"`, {
            hint: 'Kiểm tra version.tagPrefix trong devflow.config.json.'
        });
    }
    const [major, minor, patch] = prevTag.slice(tagPrefix.length).split('.').map((n) => Number.parseInt(n, 10));
    if ([major, minor, patch].some((n) => !Number.isInteger(n))) {
        throw new DevflowError('GIT_FAILED', `Tag "${prevTag}" không phải semver`, { hint: 'Tag phải có dạng <tagPrefix>X.Y.Z.' });
    }
    if (bump === 'major') { return `${major + 1}.0.0`; }
    if (bump === 'minor') { return `${major}.${minor + 1}.0`; }
    return `${major}.${minor}.${patch + 1}`;
}

function sectionFor (commit) {
    if (commit.type === 'feat') { return SECTION_BY_TYPE.feat; }
    if (commit.type && SECTION_BY_TYPE[commit.type]) { return SECTION_BY_TYPE[commit.type]; }
    return 'Changes';
}

function renderSection ({ version, date, commits }) {
    const buckets = new Map();
    for (const commit of commits) {
        const section = sectionFor(commit);
        if (!buckets.has(section)) { buckets.set(section, []); }
        buckets.get(section).push(`- ${commit.summary} (\`${commit.hash}\`)`);
    }
    const lines = [`## [${version}] — ${date}`];
    for (const section of SECTION_ORDER) {
        const items = buckets.get(section);
        if (!items || items.length === 0) { continue; }
        lines.push(`### ${section}`, ...items);
    }
    return lines.join('\n');
}

const CHANGELOG_TITLE = '# Changelog\n\n';

function prependChangelog (existing, notes) {
    const body = (existing || '').replace(/^# Changelog\s*\n+/, '');
    return `${CHANGELOG_TITLE}${notes}\n\n${body}`.replace(/\n{3,}$/, '\n');
}

module.exports = { parseCommit, bumpFor, nextVersion, renderSection, prependChangelog, CHANGELOG_TITLE, sectionFor };
