import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.AVTOPARK_DATA || path.resolve(here, '../../data');
const publicDir = process.env.AVTOPARK_PUBLIC || path.resolve(here, '../public');
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';

const app = createApp({ dataDir, publicDir });
const runBackup = () => { try { app.locals.dailyBackup(); } catch (e) { console.error('backup', e); } };
runBackup();
setInterval(runBackup, 60 * 60 * 1000).unref();

app.listen(port, host, () => console.log(`Avtopark: http://${host}:${port}  (ma'lumot: ${dataDir})`));
