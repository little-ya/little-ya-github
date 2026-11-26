import axiosInstance from "@/utils/axiosInstance";

const productInfo = {
    getAllListForPage(pageIndex) {
        return axiosInstance.get(`/productInfo/getAllListForPage`, {
            params: {
                pageIndex
            }
        })
    },
    findProductById(id) {
        return axiosInstance.get(`/productInfo/findProductById/${id}`)
    },
    getListByPageForCategory({ classfication_id, pageIndex }) {
        return axiosInstance.get("/productInfo/getListByPageForCategory", {
            params: {
                classfication_id, pageIndex
            }
        })
    },
    queryByKeyword({ keyword, pageIndex }) {
        return axiosInstance.get("/productInfo/queryByKeyword", {
            params: {
                keyword, pageIndex
            }
        })
    }

}

export default productInfo;