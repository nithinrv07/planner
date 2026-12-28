// A map of id -> document as a list of documents that know their id
export const list = (map) => Object.entries(map || {}).map(([id, v]) => ({ ...v, id }))
