/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-23 10:08:52
 * @FilePath: \shoppingstore-app\src\main.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import { createApp } from 'vue'
import "vant/lib/index.css"
import "@/assets/iconfont/iconfont.css"
import "@/assets/css/index.css"
import PageView from "@/components/PageView";
import App from './App.vue'
import router from './router'



import { createPinia } from "pinia";
//pinia的持久化插件
import PiniaPluginPersistedState from "pinia-plugin-persistedstate";
const pinia = createPinia();
//加载持久化插件
pinia.use(PiniaPluginPersistedState);

const app = createApp(App);

// 注册全局组件
app.component("page-view", PageView)


// 懒加载插件
import { Lazyload } from 'vant';

app.use(router).use(pinia).use(Lazyload, {
    lazyComponent: true
}).mount('#app')
