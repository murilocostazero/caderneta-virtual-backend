// Backup manual do banco. Uso: node scripts/backup.js
// Gera backups/AAAA-MM-DD_HH-MM-SS/ com um arquivo por coleção.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { EJSON } = mongoose.mongo.BSON;

async function main() {
    if (!process.env.DB_CONFIG) throw new Error('DB_CONFIG não está definido no .env');
    await mongoose.connect(process.env.DB_CONFIG);
    const db = mongoose.connection.db;

    const stamp = new Date().toLocaleString('sv-SE').replace(' ', '_').replace(/:/g, '-');
    const dir = path.join(__dirname, '..', 'backups', stamp);
    const partial = `${dir}.incompleto`;
    fs.mkdirSync(partial, { recursive: true });

    const manifest = { database: db.databaseName, createdAt: new Date().toISOString(), collections: [] };
    const collections = await db.listCollections({ type: 'collection' }).toArray();

    for (const { name } of collections) {
        if (name.startsWith('system.')) continue;
        const file = fs.openSync(path.join(partial, `${name}.jsonl`), 'w');
        let count = 0;
        // relaxed: false preserva os tipos (ObjectId, datas, números)
        for await (const doc of db.collection(name).find()) {
            fs.writeSync(file, EJSON.stringify(doc, { relaxed: false }) + '\n');
            count++;
        }
        fs.closeSync(file);
        const indexes = await db.collection(name).indexes();
        manifest.collections.push({ name, count, indexes });
        console.log(`${name}: ${count} documentos`);
    }

    fs.writeFileSync(path.join(partial, 'manifest.json'), JSON.stringify(manifest, null, 2));
    fs.renameSync(partial, dir);
    console.log(`\nBackup concluído em ${dir}`);
    console.log('Guarde uma cópia fora deste computador, em local protegido: há dados pessoais de alunos.');
}

main().catch(error => { console.error('Falha no backup:', error.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
