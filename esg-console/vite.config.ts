export default {
  server: {
    port: 5176,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5186",
        rewrite: (p: string) => p.slice(4),
      },
    },
  },
};
