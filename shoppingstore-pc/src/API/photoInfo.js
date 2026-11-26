import axiosInstance from "@/utils/axiosInstance";

const photoInfo = {
    getListByPage({ product_name, pageIndex }) {
        return axiosInstance.get("/photoInfo/getListByPage", {
            params: {
                product_name, pageIndex
            }
        })
    },

}

export default photoInfo;