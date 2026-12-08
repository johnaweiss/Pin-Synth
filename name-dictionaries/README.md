# Pin Synth naming dictionaries

List 0 is derived from the noun and adjective lemma indexes of Princeton WordNet 3.0 (https://wordnet.princeton.edu/), distributed under WORDNET-LICENSE.txt. Source index copies: https://github.com/nltk/wordnet/tree/master/wn/data/wordnet-3.0.

It contains 10,000 distinct noun entries and 5,000 distinct adjective entries, with no overlap; ASCII lowercase, alphabetically sorted, space-padded to seven bytes per entry, with no line breaks. Selection favors entries with tagged senses and shorter spellings. The list has not been exhaustively reviewed for suitability.

Published IDs, slot ordering, count, width and SHA-256 must never change. Add new IDs in increasing order, and never reuse any word from any previous list. Verify all published lists with tests/names.mjs. The application loads future lists from this manifest after the available lists are consumed.
