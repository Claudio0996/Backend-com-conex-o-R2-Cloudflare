require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../features/user/model/userModel");

async function run() {
  await mongoose.connect(process.env.MONGO_URI);

  const result = await User.updateMany({ role: { $exists: false } }, { $set: { role: "admin" } });

  console.log(`Usuários migrados para role "admin": ${result.modifiedCount}`);

  await mongoose.disconnect();
}

run();
