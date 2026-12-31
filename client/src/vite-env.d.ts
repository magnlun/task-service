/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Application (client) ID of the Microsoft Entra app registration. Leave out to turn Microsoft sign-in off. */
    readonly VITE_MICROSOFT_CLIENT_ID?: string;
    /** OAuth client id of a "Web application" in Google Cloud. Leave out to turn Google sign-in off. */
    readonly VITE_GOOGLE_CLIENT_ID?: string;
    /** The server's WebSocket address, e.g. wss://api.example.com/ws/. Leave out when it is the same host as the page. */
    readonly VITE_WS_URL?: string;
}