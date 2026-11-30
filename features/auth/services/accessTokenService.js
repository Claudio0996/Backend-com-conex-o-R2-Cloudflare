const jwt = require("jsonwebtoken");

function createAccessToken({ userId, userName, role }) {
  return jwt.sign({ id: userId, name: userName, role }, process.env.JWT_SECRET, { expiresIn: "60m" });
}

exports.generateAccessToken = ({ userId, userName, role }) => {
  return createAccessToken({ userId, userName, role });
};

exports.verifyAccessToken = (token) => {
  return jwt.verify(token, process.env.JWT_SECRET);
};
