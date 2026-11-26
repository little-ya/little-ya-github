import axiosInstance from "@/utils/axiosInstance";

const productInfo = {
    getListByPage({ product_name, product_price, product_type, pageIndex }) {
        return axiosInstance.get("/productInfo/getListByPage", {
            params: {
                product_name, product_price, product_type, pageIndex
            }
        })
    },
    deleteById(id) {
        return axiosInstance.delete(`/productInfo/deleteById/${id}`);
    },
    add({ product_name, product_size, product_price, product_detail, classfication_id, photoList }) {
        return axiosInstance.post("/productInfo/add", {
            product_name, product_size, product_price, product_detail, classfication_id, photoList
        })
    },
    findProductById(id) {
        return axiosInstance.get(`/productInfo/findProductById/${id}`);
    },
    updateProductInfo(formData) {
        return axiosInstance.post(`/productInfo/updateProductInfo/${formData.get("id")}`, formData)
    },
    update({ product_name, product_size, product_price, product_detail, classfication_id, id }) {
        return axiosInstance.put(`/productInfo/update/${id}`, {
            product_name, product_size, product_price, product_detail, classfication_id
        })
    },

    addProductAndImage(formData) {
        return axiosInstance.post(`/productInfo/addProductAndImage`, formData);
    },
    getAllListForPage(pageIndex) {
        return axiosInstance.get(`/productInfo/getAllListForPage`, {
            params: {
                pageIndex
            }
        })
    }
}

export default productInfo;