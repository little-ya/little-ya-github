import axiosInstance from "@/utils/axiosInstance";

const shoppingCar = {
    add({ product_id, count }) {
        return axiosInstance.post(`/shoppingCar/add`, {
            product_id, count
        })
    },
    getListByPage({ pageIndex }) {
        return axiosInstance.get(`/shoppingCar/getListByPage`, {
            params: {
                pageIndex
            }
        })
    },
    reduce({ product_id }) {
        return axiosInstance.put("/shoppingCar/reduce", {
            product_id
        })
    },
    delete({ productIdList }) {
        return axiosInstance.post("/shoppingCar/delete", {
            productIdList
        })
    },
    getAllSelected(user_id) {
        return axiosInstance.get(`/shoppingCar/getAllSelected`, {
            params: {
                user_id
            }
        })
    }

}

export default shoppingCar;