import axiosInstance from "@/utils/axiosInstance";

const productClassfication = {
    getAllList() {
        return axiosInstance.get(`/productClassfication/getAllList`)
    }

}

export default productClassfication;