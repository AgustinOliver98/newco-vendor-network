import {createApp} from './app.js';
import {openDb, seedUsers} from './db.js';

const db = openDb();
seedUsers(db); // demo users are always present; records persist in the SQLite file across restarts
const port = Number(process.env.PORT || 3001);
createApp(db).listen(port, () => {
    console.log(`NewCo API on http://localhost:${port} (model provider: ${process.env.MODEL_PROVIDER || 'fixture'})`);
});
