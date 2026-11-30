const userService = require("../service/userService");
const { updateRoleSchema } = require("../schemas/userSchema");

exports.listUsers = async (req, res, next) => {
  try {
    const users = await userService.listUsers();

    res.status(200).json({
      success: true,
      message: "Usuários retornados com sucesso",
      data: users,
    });
  } catch (err) {
    next(err);
  }
};

exports.updateUserRole = async (req, res, next) => {
  const { id } = req.params;
  const body = req.body;

  try {
    const validatedData = updateRoleSchema.safeParse(body);
    if (!validatedData.success) {
      const errors = validatedData.error.issues.map((issue) => issue.message);

      const error = {
        message: errors,
        status: 400,
      };
      throw error;
    }

    const updatedUser = await userService.updateUserRole({ id, role: validatedData.data.role });

    res.status(200).json({
      success: true,
      message: "Papel atualizado com sucesso",
      data: updatedUser,
    });
  } catch (err) {
    next(err);
  }
};
