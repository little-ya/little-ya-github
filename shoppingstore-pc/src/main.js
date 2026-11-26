/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-10 21:23:09
 * @FilePath: \shoppingstore-pc\src\main.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import { createApp } from 'vue';
import './assets/css/index.css';
import App from './App.vue';
import router from "@/router";


// 导入消息弹窗的css
import 'element-plus/dist/index.css';
// 全局数据导入
import store from './store';
import buildRouter from './utils/buildRouter';

const app = createApp(App);

// 注册全局图标
import * as ElementPlusIconsVue from '@element-plus/icons-vue';
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
    app.component(key, component)
}


// 定义全局混合器
app.mixin({
    data() {
        return {
            baseURL: import.meta.env.VITE_API_URL
        }
    }
});
// 自定义指令
app.directive("permission-check", (el, binding, vnode) => {
    // 自定义指令后面的值
    let value = binding.value;
    // console.log(value);
    let flag = store.getters.allPermissionKeyList.includes(value);
    if (!flag) {
        // 没有权限就移除这个元素
        el.remove();
    }
})
const bootstrap = () => {
    // 启动之前，构建路由
    let permissionList = store.getters.permissionList.map(item => item.children).flat(Infinity);
    buildRouter(permissionList);
    app.use(router).use(store).mount("#app");
}

bootstrap();




