/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-12 18:32:21
 * @FilePath: \shoppingstore-pc\src\API\orderInfo.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import axiosInstance from "@/utils/axiosInstance";

const orderInfo = {
    getListByPage({ id, pageIndex }) {
        return axiosInstance.get("/orderInfo/getListByPage", {
            params: {
                id, pageIndex
            }
        })
    },
    deleteById(id) {
        axiosInstance.delete(`/orderInfo/deleteById/${id}`)
    }

}

export default orderInfo;