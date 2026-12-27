// Restaura um backup no banco indicado em RESTORE_DB (nunca usa DB_CONFIG sozinho).
// Uso: RESTORE_DB="mongodb+srv://.../teste" node scripts/restaurar.js backups/<pasta> [--substituir]
// Sem --substituir, para se alguma coleção de destino já tiver dados.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const mongoose = require('mongoose');
const { EJSON } = mongoose.mongo.BSON;

async function main() {
    const dir = process.argv[2];
    const replace = process.argv.includes('--substituir');
    if (!dir || !process.env.RESTORE_DB) {
        throw new Error('Informe a pasta do backup e a variável RESTORE_DB.');
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    await mongoose.connect(process.env.RESTORE_DB);
    const db = mongoose.connection.db;
    console.log(`Restaurando no banco "${db.databaseName}" (origem: "${manifest.database}")`);

    if (!replace) {
        for (const { name } of manifest.collections) {
            if (await db.collection(name).countDocuments()) {
                throw new Error(`A coleção "${name}" já tem dados. Use --substituir para apagar e restaurar.`);
            }
        }
    }

    for (const { name, count, indexes } of manifest.collections) {
        const collection = db.collection(name);
        if (replace) await collection.deleteMany({});
        const lines = readline.createInterface({
            input: fs.createReadStream(path.join(dir, `${name}.jsonl`)), crlfDelay: Infinity,
        });
        let batch = [];
        for await (const line of lines) {
            if (line) batch.push(EJSON.parse(line, { relaxed: false }));
            if (batch.length === 200) { await collection.insertMany(batch); batch = []; }
        }
        if (batch.length) await collection.insertMany(batch);

        for (const { key, name: indexName, unique, sparse } of indexes) {
            if (indexName === '_id_') continue;
            await collection.createIndex(key, { name: indexName, ...(unique && { unique }), ...(sparse && { sparse }) });
        }
        const restored = await collection.countDocuments();
        console.log(`${name}: ${restored} de ${count}`);
        if (restored !== count) throw new Error(`Contagem diferente em "${name}".`);
    }
    console.log('\nRestauração concluída.');
}

main().catch(error => { console.error('Falha:', error.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
