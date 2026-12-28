
      if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
        navigator.serviceWorker.register("./sw-executor.js", { scope: "./" }).catch(() => {});
      }
    