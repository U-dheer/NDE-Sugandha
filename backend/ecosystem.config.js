module.exports = {
  apps: [
    {
      name: 'vdrex-api',
      script: 'src/server.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '700M',
      restart_delay: 1000,
      exp_backoff_restart_delay: 100,
      max_restarts: 15,
      min_uptime: '10s',
      error_file: '/proc/1/fd/2',
      out_file: '/proc/1/fd/1',
      merge_logs: true,
    },
  ],
};
