# Study Area adaptive tutor integration

The React StudyArea uses the Radar AI adaptive core to select the next item in the currently filtered practice set. Existing question UI, answer validation, progress persistence, explanations, recovery mode, and simulator behavior remain intact.

The bridge maps local option tuples into normalized answer indices and converts stored question attempts into topic-keyed learning events. Selection respects the active filters and excludes the current question and explicitly excluded question IDs. It returns a question ID; the React component resolves that ID to the current visible index.

This is a client-side integration with the existing local/cloud progress store, not a new event schema or migration.
