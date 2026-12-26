# Feature slice: datasets

`createDataset(orgId, { sessionId, runId?, toolName, columns, rows })` stores the dataset with its row count, a 5-row preview and every row (`dataset_rows`, PK `(dataset_id, idx)`). `GET /api/v1/sessions/:id/datasets/:dsId?cursor=&limit=` pages rows by `idx`. Ownership is checked through the session's organization and the visibility of its case, with `sessions.getVisibleSession`: a hidden case, a missing session and another organization's session answer the same `404` (D-26, M-9). `createDataset` parses its own input with `Schema.parse`; bad input there is a server error, not a client `400` (M-3).

`display-words.ts` (M13) turns the shipment `status` and the history `kind` into words when a page of rows is served, so datasets stored earlier show them too. The stored rows and the preview keep the codes, because code compares them (the fake runner reads `kind`). An unknown code becomes readable and is never dropped. A new coded column gets its words there.
