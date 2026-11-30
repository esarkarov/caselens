# Feature slice: datasets

`createDataset(orgId, { sessionId, runId?, toolName, columns, rows })` stores the dataset with its row count, a 5-row preview and every row (`dataset_rows`, PK `(dataset_id, idx)`). `GET /api/v1/sessions/:id/datasets/:dsId?cursor=&limit=` pages rows by `idx`. Ownership is checked through the session's organization and the visibility of its case.
