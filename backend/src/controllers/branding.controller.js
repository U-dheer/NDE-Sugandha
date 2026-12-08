const pool = require('../config/db');
const {
  getBranding,
  updateBranding,
  saveLogo,
  saveFavicon,
  buildWebManifest,
} = require('../services/branding.service');
const { generatePwaIconPng } = require('../services/brandingPwa.service');
const {
  assertBrandingStoredPath,
  getAbsolutePathFromStored,
  ensureBrandingDir,
} = require('../services/brandingStorage.service');
const path = require('path');
const fs = require('fs');

async function getBrandingHandler(req, res, next) {
  try {
    const data = await getBranding();
    return res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

async function getManifestHandler(req, res, next) {
  try {
    const manifest = await buildWebManifest();
    res.setHeader('Content-Type', 'application/manifest+json');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json(manifest);
  } catch (err) {
    next(err);
  }
}

async function patchBrandingHandler(req, res, next) {
  try {
    const data = await updateBranding(req.body, req.user.id);
    return res.json({ success: true, data });
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function postLogoHandler(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Logo file required' });
    }
    const data = await saveLogo(req.file, req.user.id);
    return res.json({ success: true, data });
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function postFaviconHandler(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Favicon file required' });
    }
    const data = await saveFavicon(req.file, req.user.id);
    return res.json({ success: true, data });
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function streamBrandingAsset(req, res, next, column) {
  try {
    const { rows } = await pool.query(
      `SELECT logo_path, favicon_path, updated_at FROM company_profile WHERE id = 1`
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const relPath = rows[0][column];
    if (!relPath) {
      const fallback = [
        path.join(__dirname, '../assets/nde.png'),
        path.join(__dirname, '../../../frontend/public/nde.png'),
      ].find((p) => fs.existsSync(p));
      if (fallback) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.sendFile(fallback);
      }
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const safe = assertBrandingStoredPath(relPath);
    if (!safe) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const abs = getAbsolutePathFromStored(safe);
    if (!abs) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const v = rows[0].updated_at instanceof Date
      ? rows[0].updated_at.toISOString()
      : rows[0].updated_at;
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (req.query.v && req.query.v !== v) {
      res.setHeader('Cache-Control', 'no-cache');
    }
    return res.sendFile(abs);
  } catch (err) {
    next(err);
  }
}

function getLogoHandler(req, res, next) {
  return streamBrandingAsset(req, res, next, 'logo_path');
}

function getFaviconHandler(req, res, next) {
  return streamBrandingAsset(req, res, next, 'favicon_path');
}

async function getPwaIconHandler(req, res, next) {
  try {
    const size = parseInt(req.params.size, 10);
    const buffer = await generatePwaIconPng(size);
    if (!buffer) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buffer);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ success: false, message: err.message });
    }
    next(err);
  }
}

module.exports = {
  getBrandingHandler,
  getManifestHandler,
  patchBrandingHandler,
  postLogoHandler,
  postFaviconHandler,
  getLogoHandler,
  getFaviconHandler,
  getPwaIconHandler,
  ensureBrandingDir,
};
