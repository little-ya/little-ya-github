import axiosInstance from "@/utils/axiosInstance";

const productComment = {
    getListByPage({ order_id, comment, pageIndex }) {
        return axiosInstance.get("/productComment/getListByPage", {
            params: {
                order_id, comment, pageIndex
            }
        })
    },
    deleteById(id) {
        axiosInstance.delete(`/productComment/deleteById/${id}`)
    }

}

export default productComment;