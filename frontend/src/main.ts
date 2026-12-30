import { createApp } from "vue";
const query = new URLSearchParams(location.search);
if (!query.has("market") && query.has("launcher")) {
  void import("./mods/launcher").then(({ startLauncher }) => startLauncher());
} else {
  const view = query.has("market")
    ? import("./market/Market.vue")
    : import("./App.vue");
  void view.then(({ default: component }) =>
    createApp(component).mount("#app"),
  );
}
