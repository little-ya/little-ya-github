/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-11 09:43:46
 * @FilePath: \shoppingstore-app\vite.config.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from "path"

// https://vitejs.dev/config/
export default defineConfig({
  base: "./",
  plugins: [vue()],
  resolve: {
    alias: [
      {
        find: "@",
        replacement: path.join(__dirname, "src")
      }
    ],
    extensions: ['.js', '.ts', '.vue', ".json"]
  },
  server: {
    host: "0.0.0.0",
    port: 5176
  }
})
