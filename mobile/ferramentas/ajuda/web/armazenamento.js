export const getItemAsync = async k => localStorage.getItem(k);
export const setItemAsync = async (k, v) => localStorage.setItem(k, v);
export const deleteItemAsync = async k => localStorage.removeItem(k);
