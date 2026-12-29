// Loads settings from a .env file in the project folder, if there is one.
// Imported before everything else, because other modules read process.env when they load.
// Real environment variables win over the file. Needs Node 20.12+; older versions skip the file.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
try {
    process.loadEnvFile?.(envFile);
} catch (err) {
    if (err.code !== 'ENOENT') console.warn(`Could not read .env: ${err.message}`);
}
