/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2023-11-18 11:13:51
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-12 15:16:56
 * @FilePath: \shoppingstore-pc\src\router\index.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import { createRouter, createWebHashHistory } from "vue-router";
import Login from "@/views/Login";
import store from "@/store";

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: "/",
      redirect: {
        name: "login",
      },
    },
    {
      path: "/login",
      name: "login",
      component: Login,
      meta: {
        title: "登录",
      },
    },
    {
      path: "/manager",
      name: "manager",
      component: () => import("@/views/Manager"),
      meta: {
        title: "主页",
      },
      children: [
        {
          path: "403",
          name: "403",
          component: () => import("@/views/403"),
        },
      ],
    },
  ],
});

// 示例：
// TagView {
//   /** 页签名称 */
//   name: string;
//   /** 页签标题 */
//   title: string;
//   /** 页签路由路径 */
//   path: string;
//   /** 页签路由完整路径 */
//   fullPath: string;
//   /** 页签图标 */
//   icon?: string;
//   /** 是否固定页签 */
//   affix?: boolean;
//   /** 是否开启缓存 */
//   keepAlive?: boolean;
//   /** 路由查询参数 */
//   query?: any;
//   /** 根目录始终显示 是：根目录只有一个子路由显示目录；否：根目录只有一个子路由不显示目录，只显示子路由 */
//   alwaysShow?: boolean;
//   /** 是否显示在面包屑 */
//   breadcrumb?: boolean;
// }
// {
//   path: "home",
//   component: () => import("@/views/home/index.vue"),
//   redirect: 'noredirect', // 是否可以在面包屑上点击
//   name: "Home", // 用于 keep-alive, 必须与SFC自动推导或者显示声明的组件name一致
//   meta: {
//     title: "Home",
//     icon: "homepage",
//     affix: true,
//     keepAlive: true,
//     alwaysShow: false,
//   },
// },
// 外部链接
// {
//   path: "/external-link",
//   component: Layout,
//   children: [ {
//       component: () => import("@/views/external-link/index.vue"),
//       path: "https://www.xxx.com/",
//       meta: { title: "外部链接", icon: "link" },
//     },
//   ],
// },

// 跳转路由之前
router.beforeEach((to, from, next) => {
  if (to.matched.length === 0) {
    next({
      name: "403",
    });
  } else {
    if (to.name === "login") {
      next();
    } else {
      let token = store.getters.token;
      if (token) {
        next();
      } else {
        next({
          name: "login",
        });
      }
    }
  }
});
// 进入路由之后
router.afterEach((to, from) => {
  let title = to.meta.title;
  if (title) {
    document.title = "社区电商APP后台管理" + title;
  } else {
    document.title = "社区电商APP后台管理";
  }
});

export default router;
