export const serverPort = Number(process.env.E2E_SERVER_PORT || 13479);
export const clientPort = Number(process.env.E2E_CLIENT_PORT || 5159);
export const baseURL = `http://127.0.0.1:${clientPort}`;
