const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
    service: 'Gmail', // Ou outro provedor
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS, // senha de app do Gmail (nunca no código)
    },
});

module.exports = transporter;