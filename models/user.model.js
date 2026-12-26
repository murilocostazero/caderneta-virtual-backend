const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const userSchema = new Schema({
	name: {
		type: String,
	},
	email: {
		type: String,
		required: true,
		unique: true
	},
	password: {
		type: String,
		required: true
	},
	cpf: {
		type: String,
		required: false,
		unique: false // Certifique-se de que unique está definido como false ou omitido
	},
	phone: {
		type: String,
	},
	address: {
		type: String,
	},
	areaOfExpertise: {
		type: String,
	},
	birthDate: {
		type: Date,
	},
	createdAt: {
		type: Date,
		default: Date.now
	},
	userType: {
		type: String,
		enum: ['manager', 'teacher'],
	},
	// Escolas às quais o usuário tem acesso (alterado apenas pelo servidor)
	schools: [{ type: Schema.Types.ObjectId, ref: 'School' }],
	lastSelectedSchool: {
		type: Schema.Types.ObjectId,
		ref: 'School',
	},
	subjects: [{ type: Schema.Types.ObjectId, ref: 'SchoolSubject' }],
	resetPasswordToken: String,
	resetPasswordExpires: Date

});

module.exports = mongoose.model('User', userSchema);