/**
 * Global error handler middleware.
 * Must be registered last in the Express app.
 */
function errorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  console.error(`[ERROR] ${req.method} ${req.originalUrl} — ${status}: ${message}`);
  if (err.stack) console.error(err.stack);

  if (process.env.NODE_ENV === 'production' && status >= 500) {
    message = 'An unexpected error occurred. Please try again later.';
  }

  res.status(status).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
}

module.exports = errorHandler;
