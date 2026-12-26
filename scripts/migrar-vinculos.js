// Preenche user.schools a partir dos dados atuais.
// Uso: node scripts/migrar-vinculos.js            (simulação, não grava)
//      node scripts/migrar-vinculos.js --aplicar  (grava)
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/user.model');
const School = require('../models/school.model');

async function main() {
    const apply = process.argv.includes('--aplicar');
    await mongoose.connect(process.env.DB_CONFIG);
    const schools = await School.find().lean();
    const users = await User.find().select('name email userType schools lastSelectedSchool').lean();

    for (const user of users) {
        const links = new Map((user.schools || []).map(id => [String(id), 'já vinculado']));
        for (const school of schools) {
            const id = String(school._id);
            if (links.has(id)) continue;
            if (String(school.userId) === String(user._id)) links.set(id, 'criou a escola');
            else if ((school.teachers || []).some(t => String(t) === String(user._id))) links.set(id, 'lista de professores');
            else if (String(user.lastSelectedSchool) === id) links.set(id, 'CONFERIR: só pela última escola');
        }
        const summary = [...links].map(([id, why]) =>
            `${schools.find(s => String(s._id) === id)?.name || id} (${why})`).join('; ');
        console.log(`${user.userType || 'sem perfil'} | ${user.name} | ${user.email} | ${summary || 'SEM ESCOLA'}`);

        if (apply) await User.updateOne({ _id: user._id }, { $set: { schools: [...links.keys()] } });
    }
    console.log(apply ? `\n${users.length} usuários atualizados.` : '\nSimulação: nada foi gravado. Use --aplicar para gravar.');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => mongoose.disconnect());
