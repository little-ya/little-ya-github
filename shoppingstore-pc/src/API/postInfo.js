import axiosInstance from "@/utils/axiosInstance";

const postInfo = {
    getListByPage({ startTime, endTime, pageIndex }) {
        return axiosInstance.get("/postInfo/getListByPage", {
            params: {
                startTime, endTime, pageIndex
            }
        })
    },
    deleteById(id) {
        return axiosInstance.delete(`/postInfo/deleteById/${id}`);
    }
}

export default postInfo;