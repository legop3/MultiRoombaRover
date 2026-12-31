// Chat Content Filters
// Purpose: Provides profanity, spam, and text normalization helpers for incoming chat messages.
// Scope: Contains pure filtering logic and a keymash detector.
const { DataSet, RegExpMatcher, englishDataset, englishRecommendedTransformers } = require('obscenity');
const { PROFANITY_ALLOWLIST } = require('./constants');

const normalizedProfanityAllowlist = new Set(
  PROFANITY_ALLOWLIST
    .filter((term) => typeof term === 'string')
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean),
);

const profanityDataset = new DataSet()
  .addAll(englishDataset)
  .removePhrasesIf((phrase) => normalizedProfanityAllowlist.has(phrase.metadata?.originalWord))
  .build();

const profanityMatcher = new RegExpMatcher({
  ...profanityDataset,
  ...englishRecommendedTransformers,
  whitelistedTerms: profanityDataset.whitelistedTerms,
});

function hasProfanity(text) {
  if (typeof text !== 'string' || !text) return false;
  return profanityMatcher.hasMatch(text);
}

function isKeymash(text) {
  if (!text) return false;
  if (/(.)\1{6,}/.test(text)) return true;
  if (/^[asdfghjkl;'\-=\[\]\\]{6,}$/i.test(text)) return true;
  if (/^[qwertyuiop]{6,}$/i.test(text)) return true;
  return false;
}

function normalizeUserText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\\n/g, '\n');
}

module.exports = {
  hasProfanity,
  isKeymash,
  normalizeUserText,
};
