/** A stable colour per collection, so its dot looks the same everywhere */
const COLLECTION_COLORS = ["#b4472b", "#5f6a2e", "#4e6aa8", "#c08a2b", "#8a4f7d", "#2f7f7a"];

export const collectionColor = (id: number) => COLLECTION_COLORS[id % COLLECTION_COLORS.length];
