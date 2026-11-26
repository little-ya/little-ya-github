import axiosInstance from "@/utils/axiosInstance";

const productClassfication = {
    getListByPage({ product_type, pageIndex }) {
        return axiosInstance.get("/productClassfication/getListByPage", {
            params: {
                product_type, pageIndex
            }
        })
    },
    deleteById(id) {
        return axiosInstance.delete(`/productClassfication/deleteById/${id}`);
    },
    add({ product_type }) {
        return axiosInstance.post(`/productClassfication/add`, {
            product_type
        })
    },
    update({ product_type, id }) {
        return axiosInstance.put(`/productClassfication/update/${id}`, {
            product_type, id
        })
    },
    findById(id) {
        return axiosInstance.get(`/productClassfication/findById/${id}`);
    },
    getAllList() {
        return axiosInstance.get("/productClassfication/getAllList")
    }
}

export default productClassfication;