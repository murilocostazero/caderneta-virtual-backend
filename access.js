// Regras de autorização. Perfis: manager (tudo, nas escolas dele) e teacher (só as próprias cadernetas).
// O vínculo com a escola é o campo user.schools, que só o servidor altera.
const mongoose = require('mongoose');
const School = require('./models/school.model');
const User = require('./models/user.model');
const Classroom = require('./models/classroom.model');
const Student = require('./models/student.model');
const SchoolSubject = require('./models/schoolSubject.model');
const ExperienceField = require('./models/experienceField.model');
const Gradebook = require('./models/gradebook.model');
const Kindergarten = require('./models/kindergarten.model');

class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

const forbidden = () => new HttpError(403, 'Você não tem permissão para esta ação.');

// Transforma uma verificação assíncrona em middleware
const guard = (check) => async (req, res, next) => {
    try {
        await check(req);
        next();
    } catch (error) {
        if (error instanceof HttpError) return res.status(error.status).json({ message: error.message });
        console.error(error);
        res.status(500).json({ message: 'Erro ao verificar permissão.' });
    }
};

const isMember = (auth, schoolId) => !!schoolId && auth.schools.includes(String(schoolId));
const isManager = (auth) => auth.userType === 'manager';

const assertMember = (auth, schoolId) => { if (!isMember(auth, schoolId)) throw forbidden(); };
const assertManagerOf = (auth, schoolId) => { if (!isManager(auth)) throw forbidden(); assertMember(auth, schoolId); };

async function find(Model, id, fields) {
    if (!mongoose.isValidObjectId(id)) throw new HttpError(400, 'Identificador inválido.');
    const doc = await Model.findById(id).select(fields).lean();
    if (!doc) throw new HttpError(404, 'Registro não encontrado.');
    return doc;
}

// Garante que o registro referenciado pertence à escola
async function assertBelongs(Model, id, schoolId) {
    const doc = await find(Model, id, 'school');
    if (String(doc.school) !== String(schoolId)) throw forbidden();
}

async function assertUserOfSchool(userId, schoolId) {
    const user = await find(User, userId, 'schools');
    if (!(user.schools || []).some(s => String(s) === String(schoolId))) {
        throw new HttpError(400, 'Este usuário não pertence à escola.');
    }
}

// ---------- Escola ----------
const anyManager = guard(async (req) => { if (!isManager(req.auth)) throw forbidden(); });
const schoolMember = (param) => guard(async (req) => assertMember(req.auth, req.params[param]));
const schoolManager = (param) => guard(async (req) => assertManagerOf(req.auth, req.params[param]));
const schoolManagerBody = (field) => guard(async (req) => assertManagerOf(req.auth, req.body[field]));

// ---------- Recursos com campo "school" ----------
const resource = (Model, { manager }) => guard(async (req) => {
    const doc = await find(Model, req.params.id, 'school');
    (manager ? assertManagerOf : assertMember)(req.auth, doc.school);
});

const classroomRead = resource(Classroom, { manager: false });
const classroomManage = resource(Classroom, { manager: true });
const subjectRead = resource(SchoolSubject, { manager: false });
const subjectManage = resource(SchoolSubject, { manager: true });
const experienceRead = resource(ExperienceField, { manager: false });
const experienceManage = resource(ExperienceField, { manager: true });

const subjectTeacher = guard(async (req) => {
    const subject = await find(SchoolSubject, req.params.subjectId, 'school');
    assertManagerOf(req.auth, subject.school);
    await assertUserOfSchool(req.params.teacherId, subject.school);
});

// ---------- Alunos ----------
// Professor só consulta alunos de turmas em que tem caderneta
async function assertClassroomAccess(auth, classroomId) {
    const classroom = await find(Classroom, classroomId, 'school');
    assertMember(auth, classroom.school);
    if (isManager(auth)) return;
    const filter = { classroom: classroomId, teacher: auth.id };
    if (!(await Gradebook.exists(filter)) && !(await Kindergarten.exists(filter))) throw forbidden();
}

async function assertStudentManager(auth, studentId) {
    const student = await find(Student, studentId, 'classroom');
    const classroom = await find(Classroom, student.classroom, 'school');
    assertManagerOf(auth, classroom.school);
    return classroom.school;
}

const studentsOfClassroom = guard(async (req) => assertClassroomAccess(req.auth, req.params.classroomId));
const studentRead = guard(async (req) => {
    const student = await find(Student, req.params.id, 'classroom');
    await assertClassroomAccess(req.auth, student.classroom);
});
const studentManage = guard(async (req) => { await assertStudentManager(req.auth, req.params.id); });
const studentCreate = guard(async (req) => {
    const classroom = await find(Classroom, req.body.classroom, 'school');
    assertManagerOf(req.auth, classroom.school);
});
const studentTransfer = guard(async (req) => {
    const school = await assertStudentManager(req.auth, req.params.id);
    await assertBelongs(Classroom, req.body.oldClassroomId, school);
    await assertBelongs(Classroom, req.body.newClassroomId, school);
});

// ---------- Cadernetas (fundamental/médio e infantil) ----------
function diary(Model, param, kind) {
    async function load(req) {
        const doc = await find(Model, req.params[param], 'school teacher terms._id terms.approved');
        assertMember(req.auth, doc.school);
        if (!isManager(req.auth) && String(doc.teacher) !== req.auth.id) throw forbidden();
        return doc;
    }

    // Referências enviadas no corpo precisam ser da mesma escola
    async function assertReferences(body, schoolId) {
        if (body.classroom) await assertBelongs(Classroom, body.classroom, schoolId);
        if (body.subject && kind === 'gradebook') await assertBelongs(SchoolSubject, body.subject, schoolId);
        if (body.teacher) await assertUserOfSchool(body.teacher, schoolId);
    }

    return {
        access: guard(async (req) => { await load(req); }),
        // Bloqueia alterações em bimestre com visto
        openTerm: guard(async (req) => {
            const doc = await load(req);
            const term = (doc.terms || []).find(t => String(t._id) === req.params.termId);
            if (term && term.approved) {
                throw new HttpError(403, 'Bimestre com visto da coordenação. Peça a um gestor para retirar o visto.');
            }
        }),
        manage: guard(async (req) => {
            const doc = await load(req);
            if (!isManager(req.auth)) throw forbidden();
            await assertReferences(req.body, doc.school);
            if (req.body.newTeacherId) await assertUserOfSchool(req.body.newTeacherId, doc.school);
        }),
        update: guard(async (req) => {
            const doc = await load(req);
            delete req.body.school; // caderneta não muda de escola
            if (!isManager(req.auth)) req.body = { skill: req.body.skill };
            else await assertReferences(req.body, doc.school);
        }),
        create: guard(async (req) => {
            assertManagerOf(req.auth, req.body.school);
            await assertReferences(req.body, req.body.school);
        }),
    };
}

const gradebook = diary(Gradebook, 'id', 'gradebook');
const gradebookNested = diary(Gradebook, 'gradebookId', 'gradebook');
const kindergarten = diary(Kindergarten, 'id', 'kindergarten');
const kindergartenNested = diary(Kindergarten, 'kindergartenId', 'kindergarten');

// Lista de cadernetas de um professor: o próprio, ou um gestor da mesma escola
const teacherList = guard(async (req) => {
    if (req.params.teacherId === req.auth.id) return;
    if (!isManager(req.auth)) throw forbidden();
    const teacher = await find(User, req.params.teacherId, 'schools');
    if (!(teacher.schools || []).some(s => isMember(req.auth, s))) throw forbidden();
});

// ---------- Usuários ----------
const self = (param) => guard(async (req) => { if (req.params[param] !== req.auth.id) throw forbidden(); });

async function assertManagerOfUser(auth, userId) {
    const user = await find(User, userId, 'schools');
    if (!isManager(auth) || !(user.schools || []).some(s => isMember(auth, s))) throw forbidden();
}

const userRead = guard(async (req) => {
    if (req.params.id !== req.auth.id) await assertManagerOfUser(req.auth, req.params.id);
});
const userDelete = guard(async (req) => assertManagerOfUser(req.auth, req.params.id));
const userCreate = guard(async (req) => {
    assertManagerOf(req.auth, req.body.lastSelectedSchool);
    delete req.body.schools;
});
const userUpdate = guard(async (req) => {
    const own = req.params.id === req.auth.id;
    if (!own) await assertManagerOfUser(req.auth, req.params.id);
    delete req.body.schools;
    if (!isManager(req.auth)) delete req.body.userType;
    if (req.body.lastSelectedSchool) assertMember(req.auth, req.body.lastSelectedSchool);
});
const selectSchool = guard(async (req) => {
    if (req.params.id !== req.auth.id) throw forbidden();
    assertMember(req.auth, req.body.schoolId);
});
// Só permite (re)adicionar quem já tem vínculo com a escola
const addTeacher = guard(async (req) => {
    assertManagerOf(req.auth, req.params.schoolId);
    await assertUserOfSchool(req.body.teacherId, req.params.schoolId);
});

module.exports = {
    guard, isManager, anyManager, schoolMember, schoolManager, schoolManagerBody,
    classroomRead, classroomManage, subjectRead, subjectManage, subjectTeacher,
    experienceRead, experienceManage,
    studentsOfClassroom, studentRead, studentManage, studentCreate, studentTransfer,
    gradebook, gradebookNested, kindergarten, kindergartenNested, teacherList,
    self, userRead, userDelete, userCreate, userUpdate, selectSchool, addTeacher,
};
