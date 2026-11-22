const { conflict } = require("../../shared/app-error");

// Same shape as EMAIL_TAKEN: the message lands on the form's name field.
const nameTaken = () => {
  const message = "An item with this name already exists.";
  return conflict("NAME_TAKEN", message, { fields: [{ field: "name", message }] });
};

module.exports = { nameTaken };
