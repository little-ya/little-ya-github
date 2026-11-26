/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-10 21:19:39
 * @FilePath: \shoppingstore-app\src\utils\axiosInstance.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */

import axios from "axios";
import userInfoStore from "@/store/userInfoStore";



const axiosInstance = axios.create({
    baseURL: `${import.meta.env.VITE_API_URL}/api`,
    timeout: 6000,
    timeoutErrorMessage: "请求服务器超时",
});

// 请求拦截
axiosInstance.interceptors.request.use(req => {
    let _userInfoStore = userInfoStore();
    let token = _userInfoStore.token;
    if (token) {
        req.headers["Authorization"] = token;
    }
    return req;
});

axiosInstance.interceptors.response.use(resp => {
    if (resp.data.code === 0) {
        return Promise.reject(resp.data);
    }
    else {
        return Promise.resolve(resp.data);
    }
}, error => {
    return Promise.resolve(error.message)
})

export default axiosInstance;