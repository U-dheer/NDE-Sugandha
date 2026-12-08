const { pushMutations } = require('../services/syncPush.service');
const { pullChanges } = require('../services/syncPull.service');
const { pullWarehouseChanges } = require('../services/syncPullWarehouse.service');

function useWarehousePull(user) {
  return user?.role === 'warehouse';
}

async function syncPush(req, res, next) {
  try {
    const { deviceId, mutations } = req.body;
    if (!Array.isArray(mutations) || mutations.length === 0) {
      return res.status(422).json({
        success: false,
        message: 'mutations array is required',
      });
    }
    if (mutations.length > 20) {
      return res.status(422).json({
        success: false,
        message: 'Maximum 20 mutations per batch',
      });
    }

    const result = await pushMutations({ deviceId, mutations }, req.user);
    return res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  syncPush,
  syncPull: async (req, res, next) => {
    try {
      const { since, deviceId } = req.query;
      if (deviceId && typeof deviceId === 'string' && !/^[0-9a-f-]{36}$/i.test(deviceId)) {
        return res.status(422).json({ success: false, message: 'Invalid deviceId' });
      }
      const result = useWarehousePull(req.user)
        ? await pullWarehouseChanges({ since })
        : await pullChanges({ since, user: req.user });
      return res.json(result);
    } catch (err) {
      if (err.message === 'Invalid since timestamp') {
        return res.status(422).json({ success: false, message: err.message });
      }
      next(err);
    }
  },
};
