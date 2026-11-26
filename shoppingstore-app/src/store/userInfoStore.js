/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-07-05 17:26:06
 * @FilePath: \shoppingstore-app\src\store\userInfoStore.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import { defineStore } from "pinia";
import WebStorageCache from "web-storage-cache";
const cache = new WebStorageCache({
  storage: window.localStorage,
  exp: 1 * 60 * 60 * 24,
});

const userInfoStore = defineStore("userInfoStore", {
  state() {
    return {
      userInfo: {},
    };
  },
  actions: {
    setUserInfo(userInfo) {
      this.userInfo = userInfo;
    },
    setAvatar(avatar) {
      this.userInfo.avatar = avatar;
    },
  },
  getters: {
    user_id(state) {
      return state.userInfo.user_id || "";
    },
    nick_name(state) {
      return state.userInfo.nick_name || "";
    },
    avatar(state) {
      return state.userInfo.avatar || "";
    },
    token(state) {
      return state.userInfo.token || "";
    },
  },
  // 持久化
  persist: {
    key: "userInfoStore",
    storage: {
      getItem(key) {
        return cache.get(key);
      },
      setItem(key, value) {
        return cache.set(key, value);
      },
      removeItem(key) {
        return cache.delete(key);
      },
      clear() {
        return cache.clear();
      },
    },
  },
});

export default userInfoStore;
