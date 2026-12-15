// Explicit DB on both reads; never switch the workspace or reopen connections.
export const readKeyForCompare = (connID, db, key) => window.go.main.App.ReadKeyForCompare(connID, db, key)
