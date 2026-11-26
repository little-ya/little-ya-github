/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-04-03 12:53:29
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-10 11:28:16
 * @FilePath: \shoppingstore-app\src\API\userAddress.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */

import axiosInstance from "@/utils/axiosInstance";
const userAddress = {
    add({ receiver_name, receiver_phone, is_default_address, province, city, area, address_detail, is_checked }) {
        return axiosInstance.post("/userAddress/add", {
            receiver_name, receiver_phone, is_default_address, province, city, area, address_detail, is_checked
        })
    },
    edit({ id, receiver_name, receiver_phone, is_default_address, province, city, area, address_detail, is_checked }) {
        return axiosInstance.post("/userAddress/edit", {
            id, receiver_name, receiver_phone, is_default_address, province, city, area, address_detail, is_checked
        })
    },
    getAllListForUser() {
        return axiosInstance.get("/userAddress/getAllListForUser")
    },
    getDetailById(id) {
        return axiosInstance.get(`/userAddress/getDetailById`, {
            params: {
                id
            }
        })
    },
    getDefaultAddress() {
        return axiosInstance.get("/userAddress/getDefaultAddress")
    },
    deleteById({ id }) {
        return axiosInstance.post(`/userAddress/deleteById`, { id })
    },
    getCheckedAddress() {
        return axiosInstance.get("/userAddress/getCheckedAddress")
    }
}

export default userAddress;