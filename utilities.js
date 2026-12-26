const jwt = require('jsonwebtoken');
const User = require('./models/user.model');

function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];    
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.sendStatus(401);

    jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, async (err, payload) => {
        if (err) return res.sendStatus(401);
        try {
            // Perfil e escolas vêm sempre do banco, não do token
            const current = await User.findById(payload.user?._id).select('userType schools').lean();
            if (!current) return res.sendStatus(401);
            req.user = payload;
            req.auth = {
                id: String(current._id),
                userType: current.userType,
                schools: (current.schools || []).map(String),
            };
            next();
        } catch (error) {
            console.error(error);
            res.sendStatus(500);
        }
    });
}

function sortLessonsInGradebook(gradebook) {
    gradebook.terms.forEach(term => {
        term.lessons.sort((a, b) => new Date(a.date) - new Date(b.date));
    });
    return gradebook;
}

module.exports = {
    authenticateToken,
    sortLessonsInGradebook
}