/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-04-15 11:12:32
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-16 14:52:49
 * @FilePath: \shoppingstore-app\src\API\orderInfo.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
import axiosInstance from "@/utils/axiosInstance";
const orderInfo = {
    getOrderListForUser({ order_status, pageIndex }) {
        return axiosInstance.get("/orderInfo/getOrderListForUser", {
            params: {
                order_status, pageIndex
            }
        });
    },
    add({ address_id, order_total_amount, order_status, productList }) {
        return axiosInstance.post("/orderInfo/add", {
            address_id, order_total_amount, order_status, productList
        })
    },
    findProductById({ id }) {
        return axiosInstance.get(`/orderInfo/findProductById`, {
            params: {
                id
            }
        })
    }
}
export default orderInfo;