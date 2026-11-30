const { hashPassword } = require("../../security/services/passwordService");
const User = require("../repositories/userRepository");
const { existingUser, notExistingUser } = require("../../../core/ErrorObjects");

exports.createUser = async ({ userName, email, password }) => {
  const foundUser = await User.findUserByEmail({ email });

  if (foundUser) {
    const error = existingUser();
    throw error;
  }

  const hashedPassword = await hashPassword(password);

  return await User.saveUser({ userName, email, passwordHash: hashedPassword, role: "viewer" });
};

exports.findUserByEmail = async ({ email }) => {
  return await User.findUserByEmail({ email: email });
};

exports.findFullUser = async ({ email }) => {
  return await User.findUserWithPassowrd({ email });
};

exports.findById = async ({ id }) => {
  return await User.findById({ id });
};

exports.listUsers = async () => {
  return await User.listUsers();
};

exports.updateUserRole = async ({ id, role }) => {
  const updatedUser = await User.updateRole({ id, role });

  if (!updatedUser) {
    const error = notExistingUser();
    throw error;
  }

  return updatedUser;
};
