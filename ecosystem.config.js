module.exports = {
  apps: [
    {
      name: "tally-server",
      cwd: "./packages/server",
      script: "npx",
      args: "ts-node-dev --respawn src/index.ts",
      interpreter: "none",
      watch: false,
      env: {
        NODE_ENV: "development",
        PORT: 3000,
        HOST: "0.0.0.0",
        MCX500_ENABLED: "true",
        MCX500_HOST: "192.168.18.93",
        MCX500_PORT: 80,
        MCX500_PASSWORD: "culto@ovivo1"
      }
    },
    {
      name: "tally-client",
      cwd: "./packages/client",
      script: "npx",
      args: "vite",
      interpreter: "none",
      watch: false,
      env: {
        VITE_SERVER_URL: "http://localhost:3000"
      }
    }
  ]
};
