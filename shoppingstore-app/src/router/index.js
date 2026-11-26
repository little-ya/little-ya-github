import { createRouter, createWebHashHistory } from "vue-router";
import Home from "@/views/Home"
import FirstPage from "@/views/FirstPage"
import Message from "@/views/Message"
import Shopping from "@/views/Shopping"
import My from "@/views/My"
import CoverPage from "@/views/CoverPage"
import Login from "@/views/Login"

const router = createRouter({
    history: createWebHashHistory(),
    routes: [
        {
            path: "/",
            redirect: {
                name: "coverPage"
            }
        },
        {
            path: "/coverPage",
            name: "coverPage",
            component: CoverPage,
        },
        {
            path: "/login",
            name: "login",
            component: Login,
        },
        {
            path: "/search",
            name: "search",
            component: () => import("@/views/Search"),
        },
        {
            path: "/myOrder",
            name: "myOrder",
            component: () => import("@/views/MyOrder"),
        },
        {
            path: "/shoppingCar",
            name: "shoppingCar",
            component: () => import("@/views/ShoppingCar"),
        },
        {
            path: "/shoppingDetail/:id",
            name: "shoppingDetail",
            component: () => import("@/views/ShoppingDetail"),
        },
        {
            path: "/searchProductInfo",
            name: "searchProductInfo",
            component: () => import("@/views/SearchProductInfo"),
        },
        {
            path: "/orderPay",
            name: "orderPay",
            component: () => import("@/views/OrderPay"),
        },
        {
            path: "/newAddress",
            name: "newAddress",
            component: () => import("@/views/NewAddress"),
        },
        {
            path: "/addressList",
            name: "addressList",
            component: () => import("@/views/AddressList"),
        },
        {
            path: "/home",
            name: "home",
            component: Home,
            children: [
                {
                    path: "firstPage",
                    name: "firstPage",
                    component: FirstPage,
                },
                {
                    path: "shopping",
                    name: "shopping",
                    component: Shopping,
                },
                {
                    path: "message",
                    name: "message",
                    component: Message,
                },
                {
                    path: "my",
                    name: "my",
                    component: My,
                },
            ]
        },
        {
            path: "/postDetail/:id",
            name: "postDetail",
            component: () => import("@/views/PostDetail"),
        }
    ]
});

// 跳转路由之前
// router.beforeEach((to, from, next) => {
//     if (to.name === "login") {
//         next();
//     }
//     else {
//         let token = userInfoStore.getters.token;
//         if (token) {
//             next();
//         }
//         else {
//             next({
//                 name: "login"
//             })
//         }
//     }
// });

// 进入路由之后
// router.afterEach((to, from) => {

// })

export default router;