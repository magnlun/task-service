/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Application (client) ID of the Microsoft Entra app registration. Leave out to turn Microsoft sign-in off. */
    readonly VITE_MICROSOFT_CLIENT_ID?: string;
}