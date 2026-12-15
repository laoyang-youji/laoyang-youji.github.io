import http from "http"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, "..", "public")
const port = Number(process.env.PORT || 8080)

const mimes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
}

const server = http.createServer((req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0])
    const rel = urlPath.replace(/^\/+/, "")
    let fp = path.join(root, rel)
    if (!fp.startsWith(root)) {
      res.writeHead(403)
      return res.end("Forbidden")
    }
    if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) {
      fp = path.join(fp, "index.html")
    } else if (!fs.existsSync(fp) && fs.existsSync(fp + ".html")) {
      fp = fp + ".html"
    } else if (!fs.existsSync(fp) && fs.existsSync(path.join(fp, "index.html"))) {
      fp = path.join(fp, "index.html")
    }
    if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      const p404 = path.join(root, "404.html")
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" })
      return res.end(fs.existsSync(p404) ? fs.readFileSync(p404) : "Not Found")
    }
    const ext = path.extname(fp).toLowerCase()
    res.writeHead(200, {
      "Content-Type": mimes[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    })
    fs.createReadStream(fp).pipe(res)
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" })
    res.end(String(err))
  }
})

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.log(`端口 ${port} 已被占用，说明本地预览服务已在运行中：http://localhost:${port}`)
    console.log(`若要换端口启动，可设置 PORT=8081 后再运行。`)
    process.exit(0)
  }
  console.error(err)
  process.exit(1)
})

server.listen(port, "127.0.0.1", () => {
  console.log(`本地预览已启动：http://localhost:${port}`)
  console.log(`（关闭本窗口或按 Ctrl+C 停止预览）`)
})
