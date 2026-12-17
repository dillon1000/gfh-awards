import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { installAnalytics } from "./analytics/Analytics.ts"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"
import "./ui/tokens.css"
import "./ui/global.css"
import "./app.css"

installAnalytics()
addEventListener("vite:preloadError", () => location.reload())

const Main = Layer.suspend(() =>
  BrowserHost.mount(App, Router.props(AppRoute), document.getElementById("app")!)
).pipe(Layer.provide([BrowserRouter.layer({ routes: AppRoute }), FetchHttpClient.layer]))

Layer.launch(Main).pipe(Effect.runFork)
