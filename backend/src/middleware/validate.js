/**
 * validate middleware
 *
 * Reads express-validator errors from the request and returns
 * a 422 response if any exist.  Add AFTER your validation chain:
 *
 *   router.post('/route', [body('field').notEmpty()], validate, handler)
 */

const { validationResult } = require('express-validator');

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array().map(e => ({ field: e.path, message: e.msg })),
    });
  }
  next();
}

module.exports = validate;
