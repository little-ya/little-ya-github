/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-10 21:24:54
 * @FilePath: \shoppingstore-pc\src\utils\axiosInstance.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import store from "@/store";
import axios from "axios";
import { ElMessage } from "element-plus";
import router from "@/router";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  timeout: 6000,
  timeoutErrorMessage: "请求服务器超时",
});

// 请求拦截
axiosInstance.interceptors.request.use((req) => {
  let token = store.getters.token;
  if (token) {
    req.headers.authorization = token;
  }
  return req;
});

axiosInstance.interceptors.response.use(
  (resp) => {
    if (resp.data.code === 0) {
      return Promise.reject(resp.data);
    } else {
      return Promise.resolve(resp.data);
    }
  },
  (error) => {
    ElMessage.error({
      message: "错误提示",
      type: error.message,
    });
    if (error.response.status === 401) {
      // 去登录
      router.replace({
        name: "login",
      });
    } else if (error.response.status === 403) {
      // 去403页面
      router.replace({
        name: "403",
      });
    }
    return Promise.resolve(error.message);
  }
);

export default axiosInstance;
