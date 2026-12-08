const { Router } = require('express');
const multer = require('multer');
const { body } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  getBrandingHandler,
  patchBrandingHandler,
  postLogoHandler,
  postFaviconHandler,
  getLogoHandler,
  getFaviconHandler,
  getManifestHandler,
  getPwaIconHandler,
  ensureBrandingDir,
} = require('../controllers/branding.controller');

const router = Router();

ensureBrandingDir();

const logoMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = file.mimetype && /^image\/(jpeg|png|webp)$/i.test(file.mimetype);
    if (!ok) {
      return cb(new Error('Only PNG, JPEG, or WebP images are allowed'));
    }
    cb(null, true);
  },
});

const faviconMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 512 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = file.mimetype && /^image\/(png|x-icon|vnd\.microsoft\.icon)$/i.test(file.mimetype);
    if (!ok) {
      return cb(new Error('Only PNG or ICO favicons are allowed'));
    }
    cb(null, true);
  },
});

function multerErrorHandler(multerMw) {
  return (req, res, next) => {
    multerMw(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ success: false, message: 'File too large' });
      }
      return res.status(400).json({ success: false, message: err.message || 'Upload failed' });
    });
  };
}

router.get('/', getBrandingHandler);
router.get('/manifest', getManifestHandler);
router.get('/pwa-icon/:size', getPwaIconHandler);
router.get('/logo', getLogoHandler);
router.get('/favicon', getFaviconHandler);

router.patch(
  '/',
  authenticate,
  authorize('super_admin'),
  [
    body('legalName').optional().isLength({ min: 2, max: 200 }),
    body('displayName').optional().isLength({ min: 2, max: 120 }),
    body('shortName').optional().matches(/^[a-zA-Z0-9 ]{2,40}$/),
    body('primaryColor').optional().matches(/^#[0-9A-Fa-f]{6}$/),
    body('accentColor').optional().matches(/^#[0-9A-Fa-f]{6}$/),
    body('email').optional({ values: 'null' }).isEmail(),
    body('bankDetails').optional().isArray(),
  ],
  validate,
  patchBrandingHandler
);

router.post(
  '/logo',
  authenticate,
  authorize('super_admin'),
  multerErrorHandler(logoMulter.single('logo')),
  postLogoHandler
);

router.post(
  '/favicon',
  authenticate,
  authorize('super_admin'),
  multerErrorHandler(faviconMulter.single('favicon')),
  postFaviconHandler
);

module.exports = router;
