// Browser code calls the backend through the app's own /api proxy (app/routes/api.tsx),
// which attaches the logged-in user's token. Server code should use backendFetch()
// from sessions.server.ts instead of this constant.
export const API_URL = '/api'

// Longest text each field can hold. Keep in sync with MAX_* in backend/app.py.
export const LIMITS = {
    title: 60,
    description: 200,
    cardText: 5000,
    folderName: 40,
    tags: 10,
    tagLength: 24,
    bulkCards: 200
}
