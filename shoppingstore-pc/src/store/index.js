/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-02-07 08:35:10
 * @FilePath: \shoppingstore-pc\src\store\index.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import { createStore } from "vuex";
// 引入插件
import createPersistedState from "vuex-persistedstate";
import WebStorageCache from "web-storage-cache";

let wsCache = new WebStorageCache({
    storage: window.localStorage,
    exp: 1 * 60 * 60 * 24
})



const store = createStore({
    state: {
        userInfo: {},
        isCollapseMenu: false,
    },
    mutations: {
        setUserInfo(state, userInfo) {
            state.userInfo = userInfo;
        },
        toggleCollapseMenu(state) {
            state.isCollapseMenu = !state.isCollapseMenu;
        }
    },
    actions: {
        setUserInfo({ commit }, userInfo) {
            commit("setUserInfo", userInfo);
        },
        loginOut({ commit }) {
            commit("setUserInfo", {})
        },
        toggleCollapseMenu({commit}){
            commit("toggleCollapseMenu")
        }
    },
    getters: {
        token(state) {
            return state.userInfo.token || "";
        },
        nick_name(state) {
            return state.userInfo.nick_name
        },
        avatar(state) {
            return state.userInfo.avatar || "";
        },
        permissionList(state) {
            return state.userInfo.permissionList || [];
        },
        allPermissionKeyList: (state) => {
            let result = [];
            const eachPermissioniKey = list => {
                let arr = [];
                list.forEach(item => {
                    arr.push(item.permission_key);
                    if (item.children && Array.isArray(item.children)) {
                        arr.push(...eachPermissioniKey(item.children));
                    }
                })
                return arr;
            };
            if (state.userInfo) {
                let arr = eachPermissioniKey(state.userInfo.permissionList);
                return arr;
            } else {
                return [];
            }
        },
        isCollapseMenu: (state) => {
            return state.isCollapseMenu;
        }
    },
    plugins: [
        createPersistedState({
            storage: {
                getItem(key) {
                    return wsCache.get(key);
                },
                setItem(key, value) {
                    return wsCache.set(key, value);
                },
                removeItem(key) {
                    return wsCache.delete(key);
                }
            }
        })
    ]
})

export default store;